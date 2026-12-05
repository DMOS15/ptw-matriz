// Responsáveis temporários (página pública) e gestão de responsáveis (admin)
(() => {
    const $ = id => document.getElementById(id);
    const dataBR = iso => String(iso || '').slice(0, 10).split('-').reverse().join('/');
    const dataHoraBR = iso => iso ? `${dataBR(iso)} ${String(iso).slice(11, 16)}` : '-';
    const hojeISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });

    async function api(caminho, corpo, admin = false) {
        const opcoes = { cache: 'no-store', headers: {} };
        if (admin) opcoes.headers['X-Admin-Token'] = sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
        if (corpo) {
            opcoes.method = 'POST';
            opcoes.headers['Content-Type'] = 'application/json';
            opcoes.body = JSON.stringify(corpo);
        }
        return lerRespostaJSON(await fetch(`${API_URL}${caminho}`, opcoes));
    }

    function avisar(id, texto, ok = false) {
        const el = $(id);
        el.textContent = texto;
        el.className = `aviso ${ok ? 'aviso-ok' : 'aviso-erro'}`;
        el.hidden = !texto;
    }

    function opcoes(select, itens, vazio) {
        select.innerHTML = `<option value="">${esc(vazio)}</option>` +
            itens.map(([valor, rotulo]) => `<option value="${esc(valor)}">${esc(rotulo)}</option>`).join('');
    }

    // ------------------------------------------------------------ Página pública
    async function iniciarPublico() {
        const form = $('formTemporario');
        let responsaveis = [];

        async function listar() {
            const corpo = $('tabela-temporarios');
            try {
                const itens = await api('/temporarios');
                corpo.innerHTML = itens.length ? itens.map(i => `<tr>
                    <td data-label="Temporário"><strong>${esc(i.temporario)}</strong></td>
                    <td data-label="Área">${esc(i.area)}</td>
                    <td data-label="Autorizado por">${esc(i.responsavel)}</td>
                    <td data-label="Período">${dataBR(i.inicio)} a ${dataBR(i.fim)}</td>
                    <td data-label="Situação"><span class="badge-status ${i.situacao === 'ATIVA' ? 'ok' : 'alerta'}">${i.situacao === 'ATIVA' ? 'Temporário até ' + dataBR(i.fim) : 'Agendado'}</span></td>
                    <td><button type="button" class="btn-secundario" data-revogar="${esc(i.id)}" data-nome="${esc(i.responsavel)}">Revogar</button></td>
                </tr>`).join('') : '<tr><td colspan="6">Nenhum responsável temporário no momento.</td></tr>';
            } catch (erro) {
                corpo.innerHTML = `<tr><td colspan="6">${esc(erro.message)}</td></tr>`;
            }
        }

        $('btnNovoTemporario').addEventListener('click', async () => {
            $('modalTemporario').showModal();
            avisar('avisoTemporario', '');
            try {
                const [lista, portal] = await Promise.all([api('/responsaveis'), obterPTWDoPortal()]);
                responsaveis = lista;
                opcoes(form.responsavel, lista.filter(r => r.autenticador).map(r => [r.chave, r.nome]),
                    lista.some(r => r.autenticador) ? 'Selecione quem está autorizando' : 'Nenhum responsável com Authenticator. Procure o SHE.');
                opcoes(form.area, [], 'Escolha primeiro o responsável');
                const aptos = (portal?.ptw || []).filter(p => infoStatus(p).classe !== 'venc')
                    .sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
                opcoes(form.idfixo, aptos.map(p => [p.idfixo, `${p.nome} (${p.area || 'sem área'}) · PTW até ${p.vence_em}`]), 'Selecione a pessoa (somente PTW em dia)');
                form.inicio.value = form.inicio.min = form.fim.min = hojeISO();
            } catch (erro) {
                avisar('avisoTemporario', erro.message);
            }
        });

        form.responsavel.addEventListener('change', () => {
            const pessoa = responsaveis.find(r => r.chave === form.responsavel.value);
            opcoes(form.area, (pessoa?.areas || []).map(a => [a, a]), 'Selecione a área');
        });

        form.addEventListener('submit', async evento => {
            evento.preventDefault();
            const botao = form.querySelector('[type="submit"]');
            botao.disabled = true;
            try {
                const resposta = await api('/temporarios', Object.fromEntries(new FormData(form)));
                form.reset();
                $('modalTemporario').close();
                avisar('avisoLista', resposta.mensagem, true);
                listar();
            } catch (erro) {
                avisar('avisoTemporario', erro.message);
                form.codigo.value = '';
            } finally {
                botao.disabled = false;
            }
        });

        let revogando = '';
        $('tabela-temporarios').addEventListener('click', evento => {
            const botao = evento.target.closest('[data-revogar]');
            if (!botao) return;
            revogando = botao.dataset.revogar;
            $('textoRevogar').textContent = `Para revogar, ${botao.dataset.nome} deve informar o código do Authenticator.`;
            avisar('avisoRevogar', '');
            $('formRevogar').reset();
            $('modalRevogar').showModal();
        });
        $('formRevogar').addEventListener('submit', async evento => {
            evento.preventDefault();
            try {
                const resposta = await api(`/temporarios/${revogando}/revogar`, { codigo: evento.target.codigo.value });
                $('modalRevogar').close();
                avisar('avisoLista', resposta.mensagem, true);
                listar();
            } catch (erro) {
                avisar('avisoRevogar', erro.message);
            }
        });
        document.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
        listar();
    }

    // ------------------------------------------------------------ Admin
    function iniciarAdmin() {
        const form = $('formResponsavel');
        let responsaveis = [], autorizacoes = [], enrolando = '';

        function desenharResponsaveis() {
            const termo = normalizarNome($('buscaResponsavel').value);
            const lista = responsaveis.filter(r => !termo || normalizarNome(`${r.nome} ${r.areas.join(' ')}`).includes(termo));
            $('contadorBusca').textContent = `${lista.length} de ${responsaveis.length} responsáveis`;
            $('listaResponsaveis').innerHTML = lista.length ? lista.map(r => `<tr>
                    <td data-label="Nome"><strong>${esc(r.nome)}</strong></td>
                    <td data-label="Origem">${esc(r.origem)}</td>
                    <td data-label="Áreas">${areasResumo(r.areas)}</td>
                    <td data-label="Authenticator"><span class="badge-status ${r.autenticador ? 'ok' : 'alerta'}">${r.autenticador ? 'Ativo' : 'Não cadastrado'}</span></td>
                    <td><div class="acoes">
                        <button type="button" class="btn-secundario" data-acao="editar" data-chave="${esc(r.chave)}">Editar</button>
                        <button type="button" class="btn-secundario" data-acao="qr" data-chave="${esc(r.chave)}">${r.autenticador ? 'Recadastrar' : 'Cadastrar'} celular</button>
                        <button type="button" class="btn-secundario" data-acao="remover" data-chave="${esc(r.chave)}">Remover</button>
                    </div></td></tr>`).join('') : '<tr><td colspan="5">Nenhum responsável encontrado.</td></tr>';
        }
        $('buscaResponsavel').addEventListener('input', desenharResponsaveis);

        async function carregar() {
            try {
                const [lista, historico] = await Promise.all([api('/responsaveis'), api('/admin/autorizacoes', null, true)]);
                responsaveis = lista;
                autorizacoes = historico.autorizacoes;
                const areas = [...new Set(lista.flatMap(r => r.areas))].sort();
                $('areasExistentes').innerHTML = areas.map(a => `<label><input type="checkbox" name="area" value="${esc(a)}"> ${esc(a)}</label>`).join('');
                desenharResponsaveis();
                $('listaAutorizacoes').innerHTML = autorizacoes.length ? autorizacoes.map(a => `<tr>
                    <td data-label="Criada em">${dataHoraBR(a.criado_em)}</td>
                    <td data-label="Quem autorizou">${esc(a.responsavel)}</td>
                    <td data-label="Temporário">${esc(a.temporario)}</td>
                    <td data-label="Área">${esc(a.area)}</td>
                    <td data-label="Período">${dataBR(a.inicio)} a ${dataBR(a.fim)}</td>
                    <td data-label="Motivo">${esc(a.motivo) || '-'}</td>
                    <td data-label="Situação">${esc(a.situacao)}${a.revogado_em ? `<span class="dias-restantes">${dataHoraBR(a.revogado_em)} · ${esc(a.revogado_por)}</span>` : ''}</td>
                    <td>${['ATIVA', 'AGENDADA'].includes(a.situacao) ? `<button type="button" class="btn-secundario" data-revogar="${esc(a.id)}">Revogar</button>` : ''}</td>
                </tr>`).join('') : '<tr><td colspan="8">Nenhuma autorização registrada.</td></tr>';
                $('listaEventos').innerHTML = historico.eventos.map(e => `<tr>
                    <td data-label="Quando">${dataHoraBR(e.quando)}</td><td data-label="Ação">${esc(e.acao)}</td>
                    <td data-label="Responsável">${esc(e.responsavel)}</td><td data-label="Detalhe">${esc(e.detalhe)}</td><td data-label="IP">${esc(e.ip)}</td></tr>`).join('');
                avisar('avisoGestao', '');
            } catch (erro) {
                avisar('avisoGestao', erro.message);
            }
        }

        async function executar(acao) {
            try {
                const resposta = await acao();
                await carregar();
                avisar('avisoGestao', resposta.mensagem, true);
            } catch (erro) {
                avisar('avisoGestao', erro.message);
            }
        }

        form.addEventListener('submit', evento => {
            evento.preventDefault();
            const areas = [...form.querySelectorAll('[name="area"]:checked')].map(c => c.value)
                .concat(form.novaArea.value.split(';'));
            executar(async () => {
                const resposta = await api('/admin/responsaveis', { nome: form.nome.value, cargo: form.cargo.value, areas }, true);
                form.reset();
                return resposta;
            });
        });

        $('listaResponsaveis').addEventListener('click', async evento => {
            const botao = evento.target.closest('[data-acao]');
            if (!botao) return;
            const pessoa = responsaveis.find(r => r.chave === botao.dataset.chave);
            if (botao.dataset.acao === 'editar') {
                form.nome.value = pessoa.nome;
                form.cargo.value = pessoa.cargo || '';
                form.querySelectorAll('[name="area"]').forEach(c => { c.checked = pessoa.areas.includes(c.value); });
                form.scrollIntoView({ behavior: 'smooth' });
            } else if (botao.dataset.acao === 'remover') {
                if (confirm(`Remover ${pessoa.nome} dos responsáveis? As autorizações temporárias dele(a) serão revogadas.`)) {
                    executar(() => api('/admin/responsaveis/remover', { chave: pessoa.chave }, true));
                }
            } else {
                if (pessoa.autenticador && !confirm(`O celular atual de ${pessoa.nome} deixará de funcionar. Continuar?`)) return;
                try {
                    const dados = await api('/admin/autenticador', { chave: pessoa.chave }, true);
                    enrolando = pessoa.chave;
                    $('qrAutenticador').src = dados.qr;
                    $('segredoAutenticador').textContent = dados.segredo;
                    $('nomeAutenticador').textContent = pessoa.nome;
                    $('formAutenticador').reset();
                    avisar('avisoAutenticador', '');
                    $('modalAutenticador').showModal();
                } catch (erro) {
                    avisar('avisoGestao', erro.message);
                }
            }
        });

        $('formAutenticador').addEventListener('submit', async evento => {
            evento.preventDefault();
            try {
                const resposta = await api('/admin/autenticador/confirmar', { chave: enrolando, codigo: evento.target.codigo.value }, true);
                $('modalAutenticador').close();
                await carregar();
                avisar('avisoGestao', resposta.mensagem, true);
            } catch (erro) {
                avisar('avisoAutenticador', erro.message);
            }
        });
        // Ao fechar, o QR code e a chave saem da tela
        $('modalAutenticador').addEventListener('close', () => {
            $('qrAutenticador').removeAttribute('src');
            $('segredoAutenticador').textContent = '';
            carregar();
        });

        $('listaAutorizacoes').addEventListener('click', evento => {
            const botao = evento.target.closest('[data-revogar]');
            if (botao && confirm('Revogar esta autorização?')) {
                executar(() => api(`/admin/temporarios/${botao.dataset.revogar}/revogar`, {}, true));
            }
        });

        $('btnExportarAutorizacoes').addEventListener('click', () => {
            const celula = v => `"${String(v ?? '').replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;
            const linhas = [['Criada em', 'Quem autorizou', 'Temporário', 'Área', 'Início', 'Fim', 'Motivo', 'Situação', 'Revogada em', 'Revogada por']]
                .concat(autorizacoes.map(a => [a.criado_em, a.responsavel, a.temporario, a.area, a.inicio, a.fim, a.motivo, a.situacao, a.revogado_em, a.revogado_por]));
            const link = document.createElement('a');
            link.href = URL.createObjectURL(new Blob(['﻿' + linhas.map(l => l.map(celula).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
            link.download = 'autorizacoes_temporarias.csv';
            link.click();
            URL.revokeObjectURL(link.href);
        });

        document.querySelectorAll('[data-fechar]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));
        const painel = $('dashboard');
        new MutationObserver(() => { if (painel.style.display !== 'none') carregar(); })
            .observe(painel, { attributes: true, attributeFilter: ['style'] });
    }

    document.addEventListener('DOMContentLoaded', () => {
        if ($('formTemporario')) iniciarPublico();
        if ($('formResponsavel')) iniciarAdmin();
    });
})();
