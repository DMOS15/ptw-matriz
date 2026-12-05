"""Responsáveis por área (ajustes feitos no site), autorizações temporárias e verificação por Authenticator."""
import base64
import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import struct
import time
import unicodedata
import urllib.request
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from flask import Blueprint, jsonify, request

ROOT = Path(__file__).resolve().parent.parent
FUSO = timezone(timedelta(hours=-3))
PORTAL_DADOS_URL = os.environ.get('PTW_PORTAL_DADOS_URL', 'https://dmos15.github.io/treinamentos-colaboradores/dados.json')
MAX_FALHAS = 5
BLOQUEIO_MINUTOS = 15

TABELAS = (
    'CREATE TABLE IF NOT EXISTS ajustes (chave TEXT PRIMARY KEY, nome TEXT NOT NULL, cargo TEXT, areas TEXT, removido INTEGER NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS autenticadores (chave TEXT PRIMARY KEY, segredo TEXT NOT NULL, ativo INTEGER NOT NULL DEFAULT 0, '
    'falhas INTEGER NOT NULL DEFAULT 0, bloqueado_ate BIGINT NOT NULL DEFAULT 0, ultimo_passo BIGINT NOT NULL DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS temporarios (id TEXT PRIMARY KEY, responsavel TEXT NOT NULL, chave TEXT NOT NULL, temporario TEXT NOT NULL, '
    'area TEXT NOT NULL, inicio TEXT NOT NULL, fim TEXT NOT NULL, motivo TEXT, criado_em TEXT NOT NULL, revogado_em TEXT, revogado_por TEXT)',
    'CREATE TABLE IF NOT EXISTS eventos (id TEXT PRIMARY KEY, quando TEXT NOT NULL, acao TEXT NOT NULL, responsavel TEXT, detalhe TEXT, ip TEXT)',
)


class Erro(Exception):
    def __init__(self, mensagem, status=400):
        super().__init__(mensagem)
        self.mensagem, self.status = mensagem, status


def normalizar(texto):
    sem_acento = unicodedata.normalize('NFD', str(texto or '')).encode('ascii', 'ignore').decode()
    return ' '.join(sem_acento.upper().split())


def agora():
    return datetime.now(FUSO)


CHAVE_ESTADO = 'ptw:gestao'
CHAVE_TRAVA = 'ptw:gestao:trava'
SALVAR_E_LIBERAR = ("if redis.call('get', KEYS[2]) == ARGV[2] then redis.call('set', KEYS[1], ARGV[1]) "
                    "redis.call('del', KEYS[2]) return 1 end return 0")
LIBERAR = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) end return 0"


def _redis_config():
    return os.environ.get('KV_REST_API_URL'), os.environ.get('KV_REST_API_TOKEN')


def redis(*comando):
    """Comando na API REST do Redis (Upstash) ligado ao projeto na Vercel."""
    url, token = _redis_config()
    pedido = urllib.request.Request(url, data=json.dumps(comando).encode(),
                                    headers={'Authorization': f'Bearer {token}', 'Content-Type': 'application/json'})
    try:
        with urllib.request.urlopen(pedido, timeout=8) as resposta:
            return json.load(resposta)['result']
    except Exception as falha:
        raise Erro('Banco de dados indisponível. Tente novamente em instantes.', 503) from falha


@contextmanager
def banco(leitura=False):
    """Os dados ficam em um documento no Redis, consultado com SQL em memória.

    Escritas usam uma trava, para que duas pessoas não gravem por cima uma da outra.
    Sem Redis, PTW_SQLITE permite testes locais em arquivo.
    """
    arquivo = os.environ.get('PTW_SQLITE')
    usar_redis = all(_redis_config())
    if not usar_redis and not arquivo:
        raise Erro('Banco de dados ainda não configurado.', 503)
    trava = None
    if usar_redis and not leitura:
        trava = uuid.uuid4().hex
        for _ in range(50):
            if redis('SET', CHAVE_TRAVA, trava, 'NX', 'PX', 15000):
                break
            time.sleep(0.1)
        else:
            raise Erro('Sistema ocupado. Tente novamente.', 503)
    conexao = None
    try:
        conexao = sqlite3.connect(':memory:' if usar_redis else arquivo)

        def sql(comando, valores=()):
            cursor = conexao.execute(comando, valores)
            if cursor.description is None:
                return []
            colunas = [c[0] for c in cursor.description]
            return [dict(zip(colunas, linha)) for linha in cursor.fetchall()]

        for comando in TABELAS:
            sql(comando)
        if usar_redis:
            estado = json.loads(redis('GET', CHAVE_ESTADO) or '{}')
            for tabela, linhas in estado.items():
                for linha in linhas:
                    sql(f'INSERT INTO {tabela} ({", ".join(linha)}) VALUES ({", ".join("?" * len(linha))})', tuple(linha.values()))
        yield sql
        conexao.commit()
        if trava:
            estado = {t: sql(f'SELECT * FROM {t}') for t in ('ajustes', 'autenticadores', 'temporarios', 'eventos')}
            estado['eventos'] = sorted(estado['eventos'], key=lambda e: e['quando'])[-1000:]
            if not redis('EVAL', SALVAR_E_LIBERAR, 2, CHAVE_ESTADO, CHAVE_TRAVA, json.dumps(estado, ensure_ascii=False), trava):
                raise Erro('Não foi possível gravar. Tente novamente.', 503)
            trava = None
    finally:
        if conexao:
            conexao.close()
        if trava:
            redis('EVAL', LIBERAR, 1, CHAVE_TRAVA, trava)


def registrar(sql, acao, responsavel='', detalhe=''):
    ip = (request.headers.get('X-Forwarded-For', '') or request.remote_addr or '').split(',')[0].strip()
    sql('INSERT INTO eventos (id, quando, acao, responsavel, detalhe, ip) VALUES (?, ?, ?, ?, ?, ?)',
        (uuid.uuid4().hex, agora().isoformat(timespec='seconds'), acao, responsavel, detalhe, ip))


# ---------------------------------------------------------------- Authenticator (TOTP, RFC 6238)
def _cifra():
    from cryptography.fernet import Fernet
    segredo = os.environ.get('PTW_TOKEN_SECRET')
    if not segredo:
        raise Erro('PTW_TOKEN_SECRET não configurado.', 503)
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(('totp:' + segredo).encode()).digest()))


def codigo_totp(segredo, passo):
    chave = base64.b32decode(segredo)
    resumo = hmac.new(chave, struct.pack('>Q', passo), hashlib.sha1).digest()
    inicio = resumo[-1] & 0x0F
    numero = struct.unpack('>I', resumo[inicio:inicio + 4])[0] & 0x7FFFFFFF
    return f'{numero % 1_000_000:06d}'


def conferir_codigo(chave, codigo, ativando=False):
    """Confere o código em transação própria, para que falhas e bloqueios fiquem gravados."""
    erro = None
    with banco() as sql:
        linhas = sql('SELECT * FROM autenticadores WHERE chave = ?', (chave,))
        if not linhas or (not linhas[0]['ativo'] and not ativando):
            raise Erro('Este responsável ainda não cadastrou o Authenticator. Procure o SHE.', 403)
        item, instante = linhas[0], int(time.time())
        if item['bloqueado_ate'] > instante:
            raise Erro(f'Muitos códigos errados. Aguarde {(item["bloqueado_ate"] - instante) // 60 + 1} minuto(s).', 429)
        segredo = _cifra().decrypt(item['segredo'].encode()).decode()
        informado = ''.join(c for c in str(codigo or '') if c.isdigit())
        passo_atual = instante // 30
        passo = next((p for p in (passo_atual - 1, passo_atual, passo_atual + 1)
                      if p > item['ultimo_passo'] and hmac.compare_digest(codigo_totp(segredo, p).encode(), informado.encode())), None)
        if passo is None:
            falhas = item['falhas'] + 1
            bloqueio = instante + BLOQUEIO_MINUTOS * 60 if falhas >= MAX_FALHAS else 0
            sql('UPDATE autenticadores SET falhas = ?, bloqueado_ate = ? WHERE chave = ?', (0 if bloqueio else falhas, bloqueio, chave))
            registrar(sql, 'CÓDIGO RECUSADO', chave, 'Bloqueado por tentativas' if bloqueio else f'Tentativa {falhas} de {MAX_FALHAS}')
            erro = Erro('Código inválido ou já utilizado. Aguarde o próximo código do Authenticator.', 401)
        else:
            sql('UPDATE autenticadores SET falhas = 0, bloqueado_ate = 0, ultimo_passo = ?, ativo = 1 WHERE chave = ?', (passo, chave))
    if erro:
        raise erro


# ---------------------------------------------------------------- Responsáveis
def _base_excel(carregar_publicado):
    dados = carregar_publicado('responsaveis.json') if carregar_publicado else None
    if dados is None:
        dados = json.loads((ROOT / 'dados' / 'responsaveis.json').read_text(encoding='utf-8'))
    return dados


def listar_responsaveis(sql, carregar_publicado=None):
    pessoas = {}
    for item in _base_excel(carregar_publicado):
        pessoas[normalizar(item.get('nome'))] = {**item, 'areas': item.get('areas') or [], 'origem': 'planilha'}
    for ajuste in sql('SELECT * FROM ajustes'):
        if ajuste['removido']:
            pessoas.pop(ajuste['chave'], None)
            continue
        origem = 'ajustado' if ajuste['chave'] in pessoas else 'manual'
        pessoas[ajuste['chave']] = {'nome': ajuste['nome'], 'cargo': ajuste['cargo'], 'areas': json.loads(ajuste['areas'] or '[]'), 'origem': origem}
    com_codigo = {a['chave'] for a in sql('SELECT chave FROM autenticadores WHERE ativo = 1')}
    return sorted(({**p, 'chave': k, 'autenticador': k in com_codigo} for k, p in pessoas.items()), key=lambda p: normalizar(p['nome']))


def colaboradores_portal():
    try:
        with urllib.request.urlopen(f'{PORTAL_DADOS_URL}?v={int(time.time())}', timeout=8) as resposta:
            linhas = json.loads(resposta.read().decode('utf-8-sig'))
    except Exception as falha:
        raise Erro('Portal SHECard indisponível. Não foi possível conferir o treinamento de PTW.', 503) from falha
    return [l for l in linhas if str(l.get('TREINAMENTO', '')).strip().upper() == 'PTW']


def ptw_valido_ate(linha):
    """Data de vencimento quando o PTW está em dia; None quando pendente ou vencido."""
    if str(linha.get('STATUS', '')).strip().upper() in ('PENDENTE', 'VENCIDO'):
        return None
    texto = str(linha.get('VENCE_EM') or '').strip()[:10]
    for formato in ('%d/%m/%Y', '%Y-%m-%d'):
        try:
            vence = datetime.strptime(texto, formato).date()
            return vence if vence >= agora().date() else None
        except ValueError:
            continue
    return None


def situacao(item, hoje=None):
    hoje = hoje or agora().date().isoformat()
    if item['revogado_em']:
        return 'REVOGADA'
    if item['fim'] < hoje:
        return 'ENCERRADA'
    return 'AGENDADA' if item['inicio'] > hoje else 'ATIVA'


def criar_blueprint(token_ok, carregar_publicado):
    bp = Blueprint('gestao', __name__)

    @bp.errorhandler(Erro)
    def tratar(erro):
        return jsonify({'sucesso': False, 'mensagem': erro.mensagem}), erro.status

    def exigir_admin():
        if not token_ok():
            raise Erro('Acesso administrativo necessário.', 401)

    def corpo():
        return request.get_json(silent=True) or {}

    def localizar(sql, chave):
        pessoa = next((p for p in listar_responsaveis(sql, carregar_publicado) if p['chave'] == chave), None)
        if not pessoa:
            raise Erro('Responsável não encontrado.', 404)
        return pessoa

    @bp.get('/api/responsaveis')
    def publico_responsaveis():
        with banco(leitura=True) as sql:
            return jsonify(listar_responsaveis(sql, carregar_publicado))

    @bp.get('/api/temporarios')
    def publico_temporarios():
        with banco(leitura=True) as sql:
            itens = sql('SELECT * FROM temporarios WHERE revogado_em IS NULL ORDER BY fim')
        campos = ('id', 'responsavel', 'chave', 'temporario', 'area', 'inicio', 'fim')
        return jsonify([{**{c: i[c] for c in campos}, 'situacao': situacao(i)} for i in itens if situacao(i) in ('ATIVA', 'AGENDADA')])

    @bp.post('/api/temporarios')
    def autorizar():
        dados = corpo()
        chave, area = normalizar(dados.get('responsavel')), str(dados.get('area', '')).strip()
        try:
            inicio, fim = date.fromisoformat(str(dados.get('inicio'))), date.fromisoformat(str(dados.get('fim')))
        except ValueError:
            raise Erro('Informe a data de início e a data de fim.')
        if fim < inicio or fim < agora().date():
            raise Erro('O período informado não é válido.')
        with banco() as sql:
            pessoa = localizar(sql, chave)
        if area not in pessoa['areas']:
            raise Erro('Este responsável não responde pela área escolhida.', 403)
        indicado = next((l for l in colaboradores_portal() if str(l.get('IDFIXO')) == str(dados.get('idfixo'))), None)
        if not indicado:
            raise Erro('Escolha a pessoa na lista de colaboradores do portal.')
        if normalizar(indicado.get('COLABORADOR_EXIBICAO')) == chave:
            raise Erro('O responsável não pode indicar a si mesmo.')
        vence = ptw_valido_ate(indicado)
        if not vence:
            raise Erro('A pessoa indicada não está com o treinamento de PTW em dia.')
        if fim > vence:
            raise Erro(f'O PTW da pessoa indicada vence em {vence.strftime("%d/%m/%Y")}. Escolha uma data final até esse dia.')
        conferir_codigo(chave, dados.get('codigo'))
        nome = str(indicado.get('COLABORADOR_EXIBICAO'))
        with banco() as sql:
            sql('INSERT INTO temporarios (id, responsavel, chave, temporario, area, inicio, fim, motivo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
                (uuid.uuid4().hex, pessoa['nome'], chave, nome, area, inicio.isoformat(), fim.isoformat(),
                 str(dados.get('motivo', '')).strip()[:300], agora().isoformat(timespec='seconds')))
            registrar(sql, 'AUTORIZAÇÃO CRIADA', pessoa['nome'], f'{nome} | {area} | {inicio.isoformat()} a {fim.isoformat()}')
        return jsonify({'sucesso': True, 'mensagem': f'{nome} autorizado(a) como responsável temporário(a).'})

    def _revogar(identificador, por_admin):
        with banco() as sql:
            itens = sql('SELECT * FROM temporarios WHERE id = ? AND revogado_em IS NULL', (identificador,))
        if not itens:
            raise Erro('Autorização não encontrada ou já revogada.', 404)
        item = itens[0]
        if not por_admin:
            conferir_codigo(item['chave'], corpo().get('codigo'))
        autor = 'SHE (admin)' if por_admin else item['responsavel']
        with banco() as sql:
            sql('UPDATE temporarios SET revogado_em = ?, revogado_por = ? WHERE id = ?', (agora().isoformat(timespec='seconds'), autor, identificador))
            registrar(sql, 'AUTORIZAÇÃO REVOGADA', item['responsavel'], f'{item["temporario"]} | {item["area"]} | por {autor}')
        return jsonify({'sucesso': True, 'mensagem': 'Autorização revogada.'})

    @bp.post('/api/temporarios/<identificador>/revogar')
    def revogar(identificador):
        return _revogar(identificador, False)

    @bp.post('/api/admin/temporarios/<identificador>/revogar')
    def revogar_admin(identificador):
        exigir_admin()
        return _revogar(identificador, True)

    @bp.get('/api/admin/autorizacoes')
    def historico():
        exigir_admin()
        with banco(leitura=True) as sql:
            itens = sql('SELECT * FROM temporarios ORDER BY criado_em DESC')
            eventos = sql('SELECT quando, acao, responsavel, detalhe, ip FROM eventos ORDER BY quando DESC LIMIT 300')
        return jsonify({'autorizacoes': [{**i, 'situacao': situacao(i)} for i in itens], 'eventos': eventos})

    @bp.post('/api/admin/responsaveis')
    def salvar():
        exigir_admin()
        dados = corpo()
        nome = ' '.join(str(dados.get('nome', '')).split())
        areas = sorted({str(a).strip() for a in dados.get('areas') or [] if str(a).strip()})
        if not nome or not areas:
            raise Erro('Informe o nome e pelo menos uma área.')
        chave = normalizar(nome)
        with banco() as sql:
            sql('DELETE FROM ajustes WHERE chave = ?', (chave,))
            sql('INSERT INTO ajustes (chave, nome, cargo, areas, removido) VALUES (?, ?, ?, ?, 0)',
                (chave, nome, str(dados.get('cargo') or 'Responsável por Área').strip(), json.dumps(areas, ensure_ascii=False)))
            registrar(sql, 'RESPONSÁVEL SALVO', nome, ' | '.join(areas))
        return jsonify({'sucesso': True, 'mensagem': 'Responsável salvo.'})

    @bp.post('/api/admin/responsaveis/remover')
    def remover():
        exigir_admin()
        chave = normalizar(corpo().get('chave'))
        with banco() as sql:
            pessoa = localizar(sql, chave)
            sql('DELETE FROM ajustes WHERE chave = ?', (chave,))
            sql('INSERT INTO ajustes (chave, nome, cargo, areas, removido) VALUES (?, ?, ?, ?, 1)', (chave, pessoa['nome'], '', '[]'))
            sql('DELETE FROM autenticadores WHERE chave = ?', (chave,))
            sql('UPDATE temporarios SET revogado_em = ?, revogado_por = ? WHERE chave = ? AND revogado_em IS NULL AND fim >= ?',
                (agora().isoformat(timespec='seconds'), 'SHE (responsável removido)', chave, agora().date().isoformat()))
            registrar(sql, 'RESPONSÁVEL REMOVIDO', pessoa['nome'])
        return jsonify({'sucesso': True, 'mensagem': 'Responsável removido.'})

    @bp.post('/api/admin/autenticador')
    def novo_autenticador():
        exigir_admin()
        import segno
        chave = normalizar(corpo().get('chave'))
        segredo = base64.b32encode(secrets.token_bytes(20)).decode()
        with banco() as sql:
            pessoa = localizar(sql, chave)
            sql('DELETE FROM autenticadores WHERE chave = ?', (chave,))
            sql('INSERT INTO autenticadores (chave, segredo) VALUES (?, ?)', (chave, _cifra().encrypt(segredo.encode()).decode()))
            registrar(sql, 'CADASTRO DO AUTHENTICATOR LIBERADO', pessoa['nome'])
        uri = f'otpauth://totp/{quote("Matriz PTW:" + pessoa["nome"])}?secret={segredo}&issuer={quote("Matriz PTW")}'
        return jsonify({'sucesso': True, 'qr': segno.make(uri).svg_data_uri(scale=5, border=2), 'segredo': segredo})

    @bp.post('/api/admin/autenticador/confirmar')
    def confirmar_autenticador():
        exigir_admin()
        chave = normalizar(corpo().get('chave'))
        conferir_codigo(chave, corpo().get('codigo'), ativando=True)
        with banco() as sql:
            registrar(sql, 'AUTHENTICATOR ATIVADO', chave)
        return jsonify({'sucesso': True, 'mensagem': 'Authenticator ativado.'})

    return bp
