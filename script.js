// ============================================================
// SCRIPT PRINCIPAL - MATRIZ PTW
// ============================================================

const BASE_URL = './dados/';
const API_URL = window.PTW_CONFIG?.apiUrl || (
    window.location.hostname === 'localhost' || window.location.protocol === 'file:'
        ? 'http://localhost:5001/api'
        : window.location.hostname.endsWith('.github.io')
            ? 'https://ptw-matriz.vercel.app/api'
            : '/api'
);
const ADMIN_TOKEN_KEY = 'ptw_admin_token';

async function lerRespostaJSON(resposta) {
    const contentType = resposta.headers.get('content-type') || '';
    const corpo = await resposta.text();

    if (!corpo.trim()) {
        if (!resposta.ok && resposta.status >= 500) throw new Error('❌ Erro interno da API.');
        throw new Error('❌ Resposta inválida da API.');
    }
    if (!contentType.toLowerCase().includes('application/json')) {
        if (!resposta.ok && resposta.status >= 500) throw new Error('❌ Erro interno da API.');
        throw new Error('❌ Resposta inválida da API.');
    }

    let dados;
    try {
        dados = JSON.parse(corpo);
    } catch {
        throw new Error('❌ Resposta inválida da API.');
    }
    if (!resposta.ok) {
        throw new Error(dados.mensagem || (resposta.status >= 500
            ? '❌ Erro interno da API.'
            : 'Não foi possível concluir a solicitação.'));
    }
    return dados;
}

async function verificarServidor() {
    try {
        const resposta = await fetch(`${API_URL}/status`, { cache: 'no-store' });
        const dados = await lerRespostaJSON(resposta);
        console.info('[PTW] Servidor online:', dados.status, API_URL);
        const status = document.getElementById('status-servidor');
        if (status) {
            status.textContent = 'Servidor online';
            status.className = 'servidor-online';
        }
        const statusServidor = document.getElementById('statusServidor');
        if (statusServidor) statusServidor.textContent = 'Online';
        return true;
    } catch (erro) {
        console.error('[PTW] Servidor indisponível em', API_URL, erro);
        const status = document.getElementById('status-servidor');
        if (status) {
            status.textContent = 'Servidor offline';
            status.className = 'servidor-offline';
        }
        const statusServidor = document.getElementById('statusServidor');
        if (statusServidor) statusServidor.textContent = 'Offline';
        return false;
    }
}

// ============================================================
// FUNÇÃO PARA CARREGAR DADOS
// ============================================================
async function carregarJSON(arquivo) {
    try {
        const resposta = await fetch(`${BASE_URL}${arquivo}?v=${Date.now()}`, { cache: 'no-store' });
        if (!resposta.ok) throw new Error(`Erro ao carregar ${arquivo}: ${resposta.status}`);
        return await resposta.json();
    } catch (erro) {
        console.error('Erro no carregamento:', erro);
        return [];
    }
}

// Responsáveis: lista da API (planilha + cadastros do site); sem API, usa o arquivo publicado
async function carregarResponsaveis() {
    try {
        return await lerRespostaJSON(await fetch(`${API_URL}/responsaveis`, { cache: 'no-store' }));
    } catch (erro) {
        console.warn('[PTW] API de responsáveis indisponível, usando o arquivo:', erro);
        return carregarJSON('responsaveis.json');
    }
}

// ============================================================
// ATUALIZAR DATA DO HISTÓRICO DE DOCUMENTAÇÃO
// ============================================================
function formatarDataBrasilia(dataValor) {
    if (!dataValor) return 'Sem registro';

    const data = new Date(
        typeof dataValor === 'string' && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(dataValor)
            ? `${dataValor}-03:00`
            : dataValor
    );

    if (Number.isNaN(data.getTime())) return 'Sem registro';

    return new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
    }).format(data);
}

async function obterUltimaAtualizacao() {
    const urls = [
        `${API_URL}/ultima-atualizacao`,
        `${BASE_URL}historico_atualizacoes.json?v=${Date.now()}`
    ];

    for (const url of urls) {
        try {
            const resposta = await fetch(url, { cache: 'no-store' });
            if (!resposta.ok) continue;

            const dados = await resposta.json();
            const registro = Array.isArray(dados) ? dados[0] : dados;
            const dataTexto = registro?.data || dados?.data;
            if (!dataTexto) continue;

            const data = new Date(
                typeof dataTexto === 'string' && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(dataTexto)
                    ? `${dataTexto}-03:00`
                    : dataTexto
            );
            if (!Number.isNaN(data.getTime())) return data;
        } catch (erro) {
            console.warn('[PTW] Não foi possível carregar a última atualização:', erro);
        }
    }

    return null;
}

async function atualizarData() {
    const data = await obterUltimaAtualizacao();
    const valor = data ? formatarDataBrasilia(data) : 'Sem registro';

    const el = document.getElementById('data-atualizacao');
    if (el) el.textContent = valor;

    const elHome = document.getElementById('platform-update');
    if (elHome) elHome.textContent = valor;

    const elAdmin = document.getElementById('ultimaAtualizacao');
    if (elAdmin) elAdmin.textContent = valor;
}

// ============================================================
// BOTÃO ATUALIZAR
// ============================================================
function atualizarDados() {
    window.location.reload();
}

// ============================================================
// FUNÇÃO DE ORDENAÇÃO ALFABÉTICA
// ============================================================
function ordenarPorNome(dados) {
    return dados.sort((a, b) => {
        const nomeA = (a.nome || '').toLowerCase();
        const nomeB = (b.nome || '').toLowerCase();
        return nomeA.localeCompare(nomeB);
    });
}

// ============================================================
// EXTRAIR ÁREAS ÚNICAS
// ============================================================
function extrairAreas(dados, campoAreas) {
    const areasSet = new Set();
    dados.forEach(item => {
        const areas = item[campoAreas] || [];
        areas.forEach(area => areasSet.add(area));
    });
    return Array.from(areasSet).sort();
}

// ============================================================
// EXTRAIR CARGOS ÚNICOS
// ============================================================
function extrairCargos(dados) {
    const cargosSet = new Set();
    dados.forEach(item => {
        if (item.cargo) {
            cargosSet.add(item.cargo);
        }
    });
    return Array.from(cargosSet).sort();
}

// ============================================================
// POPULAR SELECT
// ============================================================
function popularSelect(selectId, itens, labelTodos = 'TODAS AS ÁREAS') {
    const select = document.getElementById(selectId);
    if (!select) return;
    select.innerHTML = `<option value="TODAS">${labelTodos}</option>`;
    itens.forEach(item => {
        const opt = document.createElement('option');
        opt.value = item;
        opt.textContent = item;
        select.appendChild(opt);
    });
}

// ============================================================
// GERAR QR CODE
// ============================================================
function gerarQRCode(qrId) {
    const url = window.PTW_CONFIG?.publicUrl || 'https://ptw-matriz.vercel.app/';
    const qrApi = `https://api.qrserver.com/v1/create-qr-code/?size=100x100&data=${encodeURIComponent(url)}`;
    const qrImg = document.getElementById(qrId);
    if (qrImg) {
        qrImg.src = qrApi;
        qrImg.alt = 'QR Code';
        qrImg.onerror = () => {
            const aviso = document.createElement('span');
            aviso.className = 'qr-fallback';
            aviso.textContent = url;
            qrImg.replaceWith(aviso);
        };
    }
}

async function baixarQRCode(qrId) {
    const qrImg = document.getElementById(qrId);
    if (!qrImg || !qrImg.src) return;

    try {
        const resposta = await fetch(qrImg.src);
        if (!resposta.ok) throw new Error('Não foi possível baixar o QR Code.');
        const blob = await resposta.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'QRCode_Matriz_PTW.png';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    } catch (erro) {
        const link = document.createElement('a');
        link.href = qrImg.src;
        link.download = 'QRCode_Matriz_PTW.png';
        link.target = '_blank';
        link.rel = 'noopener';
        link.click();
    }
}

function definirTexto(id, valor) {
    const elemento = document.getElementById(id);
    if (!elemento) return;
    const alvo = Number(valor);
    if (!Number.isFinite(alvo) || typeof valor === 'string' && valor.trim() === '' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        elemento.textContent = valor;
        return;
    }
    const inicio = performance.now(), duracao = 900;
    (function passo(agora) {
        const t = Math.min((agora - inicio) / duracao, 1);
        elemento.textContent = Math.round(alvo * (1 - Math.pow(1 - t, 3)));
        if (t < 1) requestAnimationFrame(passo);
    })(inicio);
}

function atualizarResumoSolicitantes(dados, prefixo = '') {
    const validos = dados.filter(item => infoStatus(item).classe !== 'venc').length;
    const areas = new Set(dados.flatMap(item => item.areas || []));
    definirTexto(`${prefixo}SolicitantesTotal`, dados.length);
    definirTexto(`${prefixo}SolicitantesValidos`, validos);
    definirTexto(`${prefixo}SolicitantesVencidos`, dados.length - validos);
    definirTexto(`${prefixo}SolicitantesAreas`, areas.size);
}

function atualizarResumoResponsaveis(dados, prefixo = '') {
    const areas = new Set(dados.flatMap(item => item.areas || []));
    definirTexto(`${prefixo}ResponsaveisTotal`, dados.length);
    definirTexto(`${prefixo}ResponsaveisAreas`, areas.size);
}

function carregarResumoHome() {
    if (!document.getElementById('homeSolicitantesTotal')) return;
    Promise.all([
        carregarSolicitantes(),
        carregarResponsaveis(),
        carregarJSON('supervisores_altura.json'),
        carregarJSON('supervisores_quente.json'),
        carregarJSON('supervisores_confinado.json')
    ]).then(([solicitantes, responsaveis, altura, quente, confinado]) => {
        atualizarResumoSolicitantes(solicitantes, 'home');
        atualizarResumoResponsaveis(responsaveis, 'home');
        definirTexto('homeSupervisoresAltura', altura.length);
        definirTexto('homeSupervisoresQuente', quente.length);
        definirTexto('homeSupervisoresConfinado', confinado.length);
    });
}

// ============================================================
// EXECUTAR QUANDO A PÁGINA CARREGAR
// ============================================================
document.addEventListener('DOMContentLoaded', () => {
    atualizarData();
    verificarServidor();
    setInterval(verificarServidor, 30000);
    carregarResumoHome();

    // Gera QR Codes
    if (document.getElementById('qrIndex')) gerarQRCode('qrIndex');
    if (document.getElementById('qrSolicitantes')) gerarQRCode('qrSolicitantes');
    if (document.getElementById('qrResponsaveis')) gerarQRCode('qrResponsaveis');
    if (document.getElementById('qrSupervisores')) gerarQRCode('qrSupervisores');

    // ============================================================
    // PÁGINA: SOLICITANTES
    // ============================================================
    if (document.getElementById('tabela-solicitantes')) {
        carregarSolicitantes().then(dados => {
            if (!dados || dados.length === 0) {
                document.getElementById('tabela-solicitantes').innerHTML = 
                    '<tr><td colspan="7" style="text-align:center;padding:30px;color:#a04830;">Nenhum solicitante encontrado.</td></tr>';
                return;
            }

            dados = ordenarPorNome(dados);
            atualizarResumoSolicitantes(dados, 'stats');

            const areas = extrairAreas(dados, 'areas');
            const cargos = extrairCargos(dados);

            popularSelect('filtroAreaSolicitantes', areas);
            popularSelect('filtroCargoSolicitantes', cargos, 'TODOS OS CARGOS');

            const inputNome = document.getElementById('filtroNomeSolicitantes');
            const selectArea = document.getElementById('filtroAreaSolicitantes');
            const selectCargo = document.getElementById('filtroCargoSolicitantes');

            function renderizarSolicitantes() {
                let filtrados = [...dados];

                if (inputNome.value.trim() !== '') {
                    const termo = inputNome.value.toLowerCase().trim();
                    filtrados = filtrados.filter(item => 
                        (item.nome || '').toLowerCase().includes(termo)
                    );
                }

                if (selectArea.value !== 'TODAS') {
                    filtrados = filtrados.filter(item => {
                        const areas = item.areas || [];
                        return areas.some(area => area === selectArea.value);
                    });
                }

                if (selectCargo.value !== 'TODAS') {
                    filtrados = filtrados.filter(item => 
                        (item.cargo || '') === selectCargo.value
                    );
                }

                if (window.__statusFiltro && window.__statusFiltro !== 'todos') {
                    filtrados = filtrados.filter(item => infoStatus(item).classe === window.__statusFiltro);
                }
                window.__ultimosFiltrados = filtrados;

                const tbody = document.getElementById('tabela-solicitantes');
                tbody.innerHTML = '';

                if (filtrados.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:30px;color:#8c7454;">Nenhum resultado encontrado</td></tr>';
                    return;
                }

                filtrados.forEach(item => {
                    const st = infoStatus(item);
                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td data-label="Nome"><span class="inicial" aria-hidden="true">${iniciais(item.nome)}</span><strong>${esc(item.nome) || '-'}</strong></td>
                        <td data-label="Cargo">${esc(item.cargo) || '-'}</td>
                        <td data-label="Área">${esc(item.area) || '-'}</td>
                        <td data-label="Status"><span class="badge-status ${st.classe}">${st.rotulo}</span></td>
                        <td data-label="Vence em" data-sort="${st.ordem}">${esc(item.vence_em) || '-'}<span class="dias-restantes">${st.detalhe}</span></td>
                        <td data-label="Áreas que pode solicitar">${areasResumo(item.areas)}</td>
                    `;
                    tbody.appendChild(tr);
                });

                document.getElementById('contador-solicitantes').textContent = `${filtrados.length} registros`;
            }

            criarBarraSolicitantes(dados, renderizarSolicitantes);
            inputNome.addEventListener('input', renderizarSolicitantes);
            selectArea.addEventListener('change', renderizarSolicitantes);
            selectCargo.addEventListener('change', renderizarSolicitantes);
            renderizarSolicitantes();
        });
    }

    // ============================================================
    // PÁGINA: RESPONSÁVEIS POR ÁREA
    // ============================================================
    if (document.getElementById('tabela-responsaveis')) {
        carregarResponsaveis().then(dados => {
            if (!dados || dados.length === 0) {
                document.getElementById('tabela-responsaveis').innerHTML = 
                    '<tr><td colspan="3" style="text-align:center;padding:30px;color:#a04830;">Nenhum responsável encontrado.</td></tr>';
                return;
            }

            dados = ordenarPorNome(dados);
            atualizarResumoResponsaveis(dados, 'stats');
            fetch(`${API_URL}/ultima-atualizacao?tipo=responsaveis`, { cache: 'no-store' })
                .then(resposta => resposta.ok ? resposta.json() : null)
                .then(dadosAtualizacao => {
                    const dataTexto = dadosAtualizacao?.data;
                    if (!dataTexto) return;
                    const data = new Date(
                        typeof dataTexto === 'string' && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(dataTexto)
                            ? `${dataTexto}-03:00`
                            : dataTexto
                    );
                    if (!Number.isNaN(data.getTime())) {
                        definirTexto('statsResponsaveisAtualizacao', new Intl.DateTimeFormat('pt-BR', {
                            timeZone: 'America/Sao_Paulo',
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric'
                        }).format(data));
                    }
                })
                .catch(() => {});

            const areas = extrairAreas(dados, 'areas');
            popularSelect('filtroAreaResponsaveis', areas);

            const inputNome = document.getElementById('filtroNomeResponsaveis');
            const selectArea = document.getElementById('filtroAreaResponsaveis');

            function renderizarResponsaveis() {
                let filtrados = [...dados];

                if (inputNome.value.trim() !== '') {
                    const termo = inputNome.value.toLowerCase().trim();
                    filtrados = filtrados.filter(item => 
                        (item.nome || '').toLowerCase().includes(termo)
                    );
                }

                if (selectArea.value !== 'TODAS') {
                    filtrados = filtrados.filter(item => {
                        const areas = item.areas || [];
                        return areas.some(area => area === selectArea.value);
                    });
                }

                window.__ultimosFiltrados = filtrados;
                const tbody = document.getElementById('tabela-responsaveis');
                tbody.innerHTML = '';

                if (filtrados.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:30px;color:#8c7454;">Nenhum resultado encontrado</td></tr>';
                    return;
                }

                filtrados.forEach(item => {
                    const tr = document.createElement('tr');
                    tr.innerHTML = `
                        <td data-label="Nome"><span class="inicial" aria-hidden="true">${iniciais(item.nome)}</span><strong>${esc(item.nome) || '-'}</strong></td>
                        <td data-label="Cargo">${esc(item.cargo) || '-'}</td>
                        <td data-label="Áreas responsáveis">${areasResumo(item.areas)}</td>
                    `;
                    tbody.appendChild(tr);
                });

                document.getElementById('contador-responsaveis').textContent = `${filtrados.length} registros`;
            }

            inputNome.addEventListener('input', renderizarResponsaveis);
            selectArea.addEventListener('change', renderizarResponsaveis);
            renderizarResponsaveis();
        });
    }

    // ============================================================
    // PÁGINA: SUPERVISORES
    // ============================================================
    if (document.getElementById('tabela-supervisores')) {
        Promise.all([
            carregarJSON('supervisores_altura.json'),
            carregarJSON('supervisores_quente.json'),
            carregarJSON('supervisores_confinado.json')
        ]).then(([altura, quente, confinado]) => {
            
            const dadosMap = {
                'altura': ordenarPorNome(altura || []),
                'quente': ordenarPorNome(quente || []),
                'confinado': ordenarPorNome(confinado || [])
            };

            const todasAreas = new Set([...altura, ...quente, ...confinado].flatMap(item => item.areas || []));
            definirTexto('statsSupervisoresTotal', altura.length + quente.length + confinado.length);
            definirTexto('statsSupervisoresAreas', todasAreas.size);

            let abaAtual = 'altura';

            function renderizarSupervisores(aba) {
                const dados = dadosMap[aba] || [];
                const tbody = document.getElementById('tabela-supervisores');
                const inputNome = document.getElementById('filtroNomeSupervisores');
                const selectArea = document.getElementById('filtroAreaSupervisores');

                if (!dados || dados.length === 0) {
                    tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:30px;color:#a04830;">Nenhum supervisor encontrado.</td></tr>';
                    return;
                }

                const areas = extrairAreas(dados, 'areas');
                popularSelect('filtroAreaSupervisores', areas);

                function renderizar() {
                    let filtrados = [...dados];

                    if (inputNome.value.trim() !== '') {
                        const termo = inputNome.value.toLowerCase().trim();
                        filtrados = filtrados.filter(item => 
                            (item.nome || '').toLowerCase().includes(termo)
                        );
                    }

                    if (selectArea.value !== 'TODAS') {
                        filtrados = filtrados.filter(item => {
                            const areas = item.areas || [];
                            return areas.some(area => area === selectArea.value);
                        });
                    }

                    window.__ultimosFiltrados = filtrados;
                    tbody.innerHTML = '';

                    if (filtrados.length === 0) {
                        tbody.innerHTML = '<tr><td colspan="3" style="text-align:center;padding:30px;color:#8c7454;">Nenhum resultado encontrado</td></tr>';
                        return;
                    }

                    filtrados.forEach(item => {
                        const tr = document.createElement('tr');
                        tr.innerHTML = `
                            <td data-label="Nome"><span class="inicial" aria-hidden="true">${iniciais(item.nome)}</span><strong>${esc(item.nome) || '-'}</strong></td>
                            <td data-label="Cargo">${esc(item.cargo) || '-'}</td>
                            <td data-label="Áreas que supervisiona">${areasResumo(item.areas)}</td>
                        `;
                        tbody.appendChild(tr);
                    });

                    document.getElementById('contador-supervisores').textContent = `${filtrados.length} registros`;
                }

                const novoInput = inputNome.cloneNode(true);
                const novoSelect = selectArea.cloneNode(true);
                inputNome.parentNode.replaceChild(novoInput, inputNome);
                selectArea.parentNode.replaceChild(novoSelect, selectArea);

                document.getElementById('filtroNomeSupervisores').addEventListener('input', renderizar);
                document.getElementById('filtroAreaSupervisores').addEventListener('change', renderizar);
                renderizar();
            }

            document.querySelectorAll('.aba').forEach(btn => {
                btn.addEventListener('click', function() {
                    document.querySelectorAll('.aba').forEach(b => b.classList.remove('ativa'));
                    this.classList.add('ativa');
                    abaAtual = this.dataset.aba;
                    renderizarSupervisores(abaAtual);
                });
            });

            renderizarSupervisores('altura');
        });
    }
});

// ============================================================
// FUNÇÕES DO MODAL DE UPLOAD
// ============================================================

let arquivoSelecionado = null;
let tipoUpload = '';

const nomesArquivos = {
    'treinamentos': 'Treinamentos obrigatórios (SHE-QUALID).xlsx',
    'responsaveis': 'SHE 10 - B Work Permit Systems-Responsibility.xlsx',
    'supervisores': 'SHE 10 - B Work Permit Systems-Responsibility.xlsx',
    'matriz': 'SHE 10 - B Work Permit Systems-Responsibility.xlsx'
};

const descricoes = {
    'treinamentos': 'Selecione o arquivo Excel de treinamentos para atualizar a lista de Solicitantes:',
    'responsaveis': 'Selecione o arquivo Excel com a aba "RESPONSAVEIS DE AREA" para atualizar os responsáveis:',
    'supervisores': 'Selecione o arquivo Excel com as abas de supervisores para atualizar a lista:',
    'matriz': 'Selecione o arquivo Excel completo com todas as abas de responsáveis e supervisores:'
};

const titulos = {
    'treinamentos': '📤 Upload Treinamentos (Solicitantes)',
    'responsaveis': '📤 Upload Responsáveis por Área',
    'supervisores': '📤 Upload Supervisores',
    'matriz': '📤 Upload Matriz Completa'
};

function abrirModalUpload(tipo) {
    tipoUpload = tipo;
    
    document.getElementById('modalTitulo').textContent = titulos[tipo] || '📤 Upload Excel';
    document.getElementById('modalDescricao').textContent = descricoes[tipo] || 'Selecione o arquivo Excel para atualizar os dados:';
    document.getElementById('nomeArquivoEsperado').textContent = nomesArquivos[tipo] || 'Arquivo Excel';
    document.getElementById('inputUsuarioUpload').value = '';
    
    document.getElementById('modalUpload').style.display = 'flex';
    document.getElementById('uploadLoading').style.display = 'none';
    document.getElementById('uploadError').style.display = 'none';
    document.getElementById('fileInfo').style.display = 'none';
    document.getElementById('btnEnviar').disabled = true;
    arquivoSelecionado = null;
    document.getElementById('fileInput').value = '';
    document.getElementById('uploadArea').classList.remove('has-file');
}

function fecharModalUpload() {
    document.getElementById('modalUpload').style.display = 'none';
}

function baixarBackupAtual() {
    document.querySelectorAll('.backup-group a[download]').forEach((link, index) => {
        setTimeout(() => link.click(), index * 180);
    });
}

document.addEventListener('click', function(event) {
    const modal = document.getElementById('modalUpload');
    if (event.target === modal) {
        fecharModalUpload();
    }
});

// ============================================================
// CONFIGURAÇÃO DO UPLOAD
// ============================================================

const uploadArea = document.getElementById('uploadArea');
const fileInput = document.getElementById('fileInput');

if (uploadArea) {
    uploadArea.addEventListener('click', function() {
        fileInput.click();
    });
}

if (fileInput) {
    fileInput.addEventListener('change', function(e) {
        if (e.target.files.length > 0) {
            processarArquivoSelecionado(e.target.files[0]);
        }
    });
}

if (uploadArea) {
    uploadArea.addEventListener('dragover', function(e) {
        e.preventDefault();
        this.classList.add('dragover');
    });

    uploadArea.addEventListener('dragleave', function(e) {
        e.preventDefault();
        this.classList.remove('dragover');
    });

    uploadArea.addEventListener('drop', function(e) {
        e.preventDefault();
        this.classList.remove('dragover');
        if (e.dataTransfer.files.length > 0) {
            processarArquivoSelecionado(e.dataTransfer.files[0]);
        }
    });
}

function processarArquivoSelecionado(file) {
    const extensao = file.name.split('.').pop().toLowerCase();
    if (!['xlsx', 'xls'].includes(extensao)) {
        document.getElementById('uploadError').textContent = '⚠️ Selecione um arquivo Excel (.xlsx ou .xls)';
        document.getElementById('uploadError').style.display = 'block';
        return;
    }
    
    if (file.size > 50 * 1024 * 1024) {
        document.getElementById('uploadError').textContent = '⚠️ Arquivo muito grande (máximo 50MB)';
        document.getElementById('uploadError').style.display = 'block';
        return;
    }
    
    arquivoSelecionado = file;
    
    const fileInfo = document.getElementById('fileInfo');
    const fileName = document.getElementById('fileName');
    const tamanho = (file.size / 1024 / 1024).toFixed(2);
    fileName.textContent = `📄 ${file.name} (${tamanho} MB)`;
    fileInfo.style.display = 'block';
    uploadArea.classList.add('has-file');
    
    document.getElementById('btnEnviar').disabled = false;
    document.getElementById('uploadError').style.display = 'none';
}

// ============================================================
// ENVIAR ARQUIVO PARA O SERVIDOR
// ============================================================

function enviarArquivo() {
    if (!arquivoSelecionado) {
        document.getElementById('uploadError').textContent = '⚠️ Selecione um arquivo primeiro!';
        document.getElementById('uploadError').style.display = 'block';
        return;
    }

    const nomeUsuario = (document.getElementById('inputUsuarioUpload')?.value || '').trim();
    if (!nomeUsuario) {
        document.getElementById('uploadError').textContent = '⚠️ Informe o nome do usuário antes de enviar.';
        document.getElementById('uploadError').style.display = 'block';
        return;
    }
    
    const loading = document.getElementById('uploadLoading');
    const error = document.getElementById('uploadError');
    const btnEnviar = document.getElementById('btnEnviar');
    
    loading.style.display = 'block';
    loading.textContent = '⏳ Enviando e processando arquivo... Aguarde!';
    atualizarProgressoAdmin(0, 'Preparando envio...', arquivoSelecionado.name);
    error.style.display = 'none';
    btnEnviar.disabled = true;
    
    const formData = new FormData();
    formData.append('arquivo', arquivoSelecionado);
    formData.append('usuario', nomeUsuario);
    
    const rotas = {
        'treinamentos': '/api/upload_treinamentos',
        'responsaveis': '/api/upload_responsaveis',
        'supervisores': '/api/upload_supervisores',
        'matriz': '/api/upload_matriz'
    };
    const rota = (rotas[tipoUpload] || '/api/upload_treinamentos').replace(/^\/api/, '');
    
    verificarServidor().then(servidorOnline => {
        if (!servidorOnline) {
            throw new Error('Servidor indisponível. Inicie a API na porta 5001 e tente novamente.');
        }
        atualizarProgressoAdmin(10, 'Enviando arquivo...', arquivoSelecionado.name);
        return fetch(`${API_URL}${rota}`, {
            method: 'POST',
            headers: { 'X-Admin-Token': sessionStorage.getItem(ADMIN_TOKEN_KEY) || '' },
            body: formData
        });
    }).then(response => lerRespostaJSON(response)).then(data => {
        if (!data.sucesso) throw new Error(data.mensagem || 'O servidor não conseguiu processar o arquivo.');
        loading.style.display = 'none';
        atualizarProgressoAdmin(100, 'Concluído!', data.mensagem);
        btnEnviar.disabled = false;
        alert('✅ ' + data.mensagem);
        fecharModalUpload();
        window.location.reload();
    }).catch(err => {
        loading.style.display = 'none';
        btnEnviar.disabled = false;
        atualizarProgressoAdmin(0, 'Falha no envio.', err.message || 'Erro ao enviar arquivo.');
        error.textContent = `❌ ${err.message || 'Erro ao enviar arquivo.'}`;
        error.style.display = 'block';
        console.error('[PTW] Falha no upload:', err);
    });
}

async function verificarPin() {
    const campoPin = document.getElementById('inputPin');
    const mensagem = document.getElementById('mensagemErro');
    const pin = campoPin ? campoPin.value.trim() : '';
    if (!pin) {
        mensagem.textContent = 'Digite o PIN para continuar.';
        mensagem.style.display = 'block';
        return;
    }

    mensagem.style.display = 'none';
    try {
        const resposta = await fetch(`${API_URL}/admin/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pin })
        });
        const dados = await lerRespostaJSON(resposta);
        if (!dados.sucesso) throw new Error(dados.mensagem || 'PIN inválido.');

        sessionStorage.setItem(ADMIN_TOKEN_KEY, dados.token);
        document.getElementById('telaLogin').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        document.getElementById('mensagemSucesso').hidden = false;
        campoPin.value = '';
        verificarServidor();
        carregarHistoricoAdmin();
        carregarUploadsAtuais();
    } catch (erro) {
        mensagem.textContent = erro instanceof TypeError
            ? '❌ Servidor indisponível.'
            : (erro.message || '❌ Não foi possível acessar o servidor.');
        mensagem.style.display = 'block';
        console.error('[PTW] Falha no login:', erro);
    }
}

function atualizarProgressoAdmin(percentual, mensagem, detalhes = '') {
    const painel = document.getElementById('uploadProgresso');
    const barra = document.getElementById('progressoBarra');
    const porcentagem = document.getElementById('progressoPorcentagem');
    const texto = document.getElementById('progressoMensagem');
    const detalhe = document.getElementById('progressoDetalhes');
    if (!painel || !barra) return;
    painel.style.display = 'block';
    barra.style.width = `${percentual}%`;
    if (porcentagem) porcentagem.textContent = `${percentual}%`;
    if (texto) texto.textContent = mensagem;
    if (detalhe) detalhe.textContent = detalhes;
}

async function carregarHistoricoAdmin() {
    const tabela = document.getElementById('historicoAdmin');
    if (!tabela) return;
    try {
        const resposta = await fetch(`${API_URL}/admin/historico`, {
            headers: { 'X-Admin-Token': sessionStorage.getItem(ADMIN_TOKEN_KEY) || '' }
        });
        if (!resposta.ok) throw new Error('Não foi possível carregar o histórico.');
        const historico = await lerRespostaJSON(resposta);
        tabela.innerHTML = historico.length ? historico.map(item => {
            const data = item.data ? new Date(
                typeof item.data === 'string' && !/[Zz]|[+-]\d{2}:?\d{2}$/.test(item.data)
                    ? `${item.data}-03:00`
                    : item.data
            ) : null;
            const dataFormatada = data ? new Intl.DateTimeFormat('pt-BR', {
                timeZone: 'America/Sao_Paulo',
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
            }).format(data) : 'Sem registro';
            const horaFormatada = data ? new Intl.DateTimeFormat('pt-BR', {
                timeZone: 'America/Sao_Paulo',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit'
            }).format(data) : (item.hora || '');

            return `
            <tr>
                <td>${dataFormatada}</td>
                <td>${item.hora || horaFormatada}</td>
                <td>${item.arquivo || '-'}</td>
                <td>${item.registros ?? '-'}</td>
                <td>${item.usuario || 'Admin'}</td>
                <td><span class="${item.sucesso ? 'status-valido' : 'status-vencido'}">${item.sucesso ? 'Sucesso' : 'Erro'}</span></td>
            </tr>`;
        }).join('') : '<tr><td colspan="6">Nenhuma atualização registrada.</td></tr>';
    } catch (erro) {
        tabela.innerHTML = `<tr><td colspan="6">${erro.message}</td></tr>`;
    }
}

async function baixarXlsx(tipo, nomeArquivo) {
    try {
        const resposta = await fetch(`${API_URL}/admin/exportar/${tipo}`, {
            headers: { 'X-Admin-Token': sessionStorage.getItem(ADMIN_TOKEN_KEY) || '' }
        });
        if (!resposta.ok) throw new Error('Não foi possível gerar o arquivo XLSX.');
        const blob = await resposta.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = nomeArquivo;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    } catch (erro) {
        alert(`❌ ${erro.message}`);
    }
}

function formatarTamanhoUpload(bytes) {
    if (!bytes) return '-';
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

async function carregarUploadsAtuais() {
    try {
        const resposta = await fetch(`${API_URL}/admin/uploads-atuais`, {
            headers: { 'X-Admin-Token': sessionStorage.getItem(ADMIN_TOKEN_KEY) || '' }
        });
        const dados = await lerRespostaJSON(resposta);
        const preencher = (id, item) => {
            const elemento = document.getElementById(id);
            if (!elemento || !item) return;
            elemento.textContent = `Último arquivo: ${item.arquivo} | Enviado em: ${item.data} ${item.hora} | Tamanho: ${formatarTamanhoUpload(item.tamanho)}`;
        };
        preencher('uploadInfoTreinamentos', dados.treinamentos);
        preencher('uploadInfoMatriz', dados.matriz || dados.responsaveis || dados.supervisores);
    } catch (erro) {
        console.error('[PTW] Não foi possível carregar metadados dos uploads:', erro);
    }
}

// ============================================================
// MELHORIAS v6: utilidades, filtros por status, ordenação, CSV
// ============================================================
function esc(valor) {
    return String(valor ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function iniciais(nome) {
    const p = String(nome || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return esc((p[0][0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase());
}

function areasResumo(areas, limite = 3) {
    areas = areas || [];
    if (!areas.length) return '<span class="areas-resumo"><span class="total">Nenhuma área</span></span>';
    const chip = a => `<span>${esc(a)}</span>`;
    const visiveis = areas.slice(0, limite).map(chip).join('');
    if (areas.length <= limite) return `<div class="areas-resumo areas-lista">${visiveis}</div>`;
    const ocultas = areas.slice(limite).map(chip).join('');
    return `<div class="areas-resumo areas-lista">${visiveis}<span class="ocultas" hidden>${ocultas}</span>` +
        `<button type="button" class="mais" data-total="${areas.length}" data-limite="${limite}" aria-expanded="false">+${areas.length - limite}</button>` +
        `<span class="total">${areas.length} áreas</span></div>`;
}

function parseDataBR(texto) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(texto || '').trim());
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
}

function infoStatus(item) {
    const valido = ['NO PRAZO', 'APROVADO'].includes(item.status);
    if (String(item.status).toUpperCase() === 'PENDENTE') {
        return { classe: 'venc', rotulo: 'PTW pendente', ordem: 0, detalhe: 'sem treinamento de PTW' };
    }
    const venc = parseDataBR(item.vence_em);
    let dias = null;
    if (venc) {
        const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
        dias = Math.round((venc - hoje) / 86400000);
    }
    const ordem = venc ? venc.getTime() : 0;
    if (!valido || (dias !== null && dias < 0)) {
        return { classe: 'venc', rotulo: 'Vencido', ordem, detalhe: dias !== null && dias < 0 ? `há ${-dias} dias` : '' };
    }
    if (dias !== null && dias <= 60) {
        return { classe: 'alerta', rotulo: 'Vence em breve', ordem, detalhe: `em ${dias} dias` };
    }
    return { classe: 'ok', rotulo: 'No prazo', ordem, detalhe: dias !== null ? `em ${dias} dias` : '' };
}

function criarBarraSolicitantes(dados, renderizar) {
    const alvo = document.querySelector('.tabela-container');
    if (!alvo || document.getElementById('toolbarSolicitantes')) return;
    const cont = { todos: dados.length, ok: 0, alerta: 0, venc: 0 };
    dados.forEach(d => cont[infoStatus(d).classe]++);
    window.__statusFiltro = 'todos';
    const barra = document.createElement('div');
    barra.id = 'toolbarSolicitantes';
    barra.className = 'toolbar-lista';
    const defs = [['todos', 'Todos'], ['ok', 'No prazo'], ['alerta', 'Vencem em até 60 dias'], ['venc', 'Vencidos']];
    barra.innerHTML = defs.map(([k, r]) => `<button type="button" class="chip-filtro${k === 'todos' ? ' ativo' : ''}" data-status="${k}">${r}<span class="n">${cont[k]}</span></button>`).join('') +
        '<span class="espaco"></span><button type="button" class="btn-exportar" data-exportar>Exportar CSV</button>';
    alvo.parentNode.insertBefore(barra, alvo);
    barra.addEventListener('click', e => {
        const b = e.target.closest('.chip-filtro');
        if (!b) return;
        barra.querySelectorAll('.chip-filtro').forEach(x => x.classList.toggle('ativo', x === b));
        window.__statusFiltro = b.dataset.status;
        renderizar();
    });
}

function exportarCSV() {
    const linhas = window.__ultimosFiltrados || [];
    if (!linhas.length) return;
    const solic = !!document.getElementById('tabela-solicitantes');
    const cab = solic ? ['Nome', 'Cargo', 'Área', 'Status', 'Vence em', 'Áreas que pode solicitar'] : ['Nome', 'Cargo', 'Áreas'];
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const corpo = linhas.map(i => (solic
        ? [i.nome, i.cargo, i.area, infoStatus(i).rotulo, i.vence_em, (i.areas || []).join(' | ')]
        : [i.nome, i.cargo, (i.areas || []).join(' | ')]).map(q).join(';'));
    const csv = '\ufeff' + [cab.map(q).join(';'), ...corpo].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `matriz-ptw-${document.title.split(' ')[0].toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
}

document.addEventListener('click', e => {
    const mais = e.target.closest('.areas-resumo .mais');
    if (mais) {
        const cont = mais.closest('.areas-resumo');
        const oculto = cont.querySelector('.ocultas');
        const aberto = !oculto.hidden;
        oculto.hidden = aberto;
        mais.setAttribute('aria-expanded', String(!aberto));
        mais.textContent = aberto ? `+${mais.dataset.total - mais.dataset.limite}` : 'ver menos';
        return;
    }
    if (e.target.closest('[data-exportar]')) exportarCSV();
    const th = e.target.closest('th.ordenavel');
    if (th) ordenarTabela(th);
    if (e.target.closest('.btn-topo')) window.scrollTo({ top: 0, behavior: 'smooth' });
});

function ordenarTabela(th) {
    const tabela = th.closest('table'), tbody = tabela.tBodies[0];
    const idx = [...th.parentNode.children].indexOf(th);
    const asc = !th.classList.contains('asc');
    th.parentNode.querySelectorAll('th').forEach(x => x.classList.remove('asc', 'desc'));
    th.classList.add(asc ? 'asc' : 'desc');
    const val = tr => {
        const td = tr.children[idx];
        return td?.dataset.sort !== undefined ? Number(td.dataset.sort) : (td?.textContent || '').trim().toLowerCase();
    };
    [...tbody.rows].filter(r => !r.classList.contains('loading-row')).sort((a, b) => {
        const x = val(a), y = val(b);
        const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y), 'pt-BR');
        return asc ? c : -c;
    }).forEach(r => tbody.appendChild(r));
}

document.addEventListener('DOMContentLoaded', () => {
    // Cabeçalhos ordenáveis (nome, cargo, área, status, vencimento)
    document.querySelectorAll('.tabela-dados thead th').forEach(th => {
        if (!/áreas que/i.test(th.textContent)) th.classList.add('ordenavel');
    });
    // Barra de exportação nas demais listas
    ['tabela-responsaveis', 'tabela-supervisores'].forEach(id => {
        const t = document.getElementById(id);
        const alvo = t && document.querySelector('.tabela-container');
        if (alvo && !document.getElementById('toolbarExport')) {
            const b = document.createElement('div');
            b.id = 'toolbarExport'; b.className = 'toolbar-lista';
            b.innerHTML = '<span class="espaco"></span><button type="button" class="btn-exportar" data-exportar>Exportar CSV</button>';
            alvo.parentNode.insertBefore(b, alvo);
        }
    });
    // Revelar ao rolar
    const itens = document.querySelectorAll('.home-hero, .institutional-indicators, .card-menu, .stat-card, .filtros, .corporate-footer');
    if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('visible'); io.unobserve(e.target); } }), { threshold: .08 });
        itens.forEach((el, i) => { el.classList.add('reveal'); el.style.transitionDelay = `${Math.min(i % 4, 3) * 70}ms`; io.observe(el); });
    }
    // Voltar ao topo
    const topo = document.createElement('button');
    topo.type = 'button'; topo.className = 'btn-topo'; topo.setAttribute('aria-label', 'Voltar ao topo'); topo.textContent = '↑';
    document.body.appendChild(topo);
    window.addEventListener('scroll', () => topo.classList.toggle('show', window.scrollY > 500), { passive: true });
});


// ============================================================
// INTEGRAÇÃO COM O PORTAL SHECARD (treinamentos de PTW)
// A matriz lê o dados.json publicado pelo portal, que já é atualizado
// automaticamente a partir do Excel. Sem o portal, usa o último dado salvo.
// ============================================================
const PORTAL_URL = window.PTW_CONFIG?.portalUrl || 'https://dmos15.github.io/treinamentos-colaboradores/';
const PORTAL_DADOS_URL = window.PTW_CONFIG?.portalDadosUrl || `${PORTAL_URL}dados.json`;
const PORTAL_CACHE_KEY = 'ptw_portal_ptw_cache';
// Nomes da matriz que o portal conhece de outra forma (primeiro + último nome)
const PORTAL_EXCECOES = { 'JOAO PEDRO ALVES RODRIGUES': 'JOAO RODRIGUES' };

function normalizarNome(texto) {
    return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

function chavesPortal(nome) {
    const n = normalizarNome(nome);
    if (PORTAL_EXCECOES[n]) return [PORTAL_EXCECOES[n]];
    const p = n.split(' ');
    if (p.length === 1) return [p[0]];
    return [`${p[0]} ${p[p.length - 1]}`, `${p[0]} ${p[1]} ${p[p.length - 1]}`];
}

async function obterPTWDoPortal() {
    try {
        const resposta = await fetch(`${PORTAL_DADOS_URL}?v=${Date.now()}`, { cache: 'no-store' });
        if (!resposta.ok) throw new Error(resposta.status);
        const linhas = await resposta.json();
        let atualizadoEm = '';
        const ptw = linhas.filter(l => {
            atualizadoEm = l.ULTIMA_ATUALIZACAO_FORMATADA || atualizadoEm;
            return /^PTW$/i.test(String(l.TREINAMENTO || '').trim());
        }).map(l => ({
            idfixo: l.IDFIXO, nome: l.COLABORADOR_EXIBICAO, cargo: l.CARGO, area: l.AREA, coordenador: l.COORDENADOR,
            status: l.STATUS, treinado_em: l.TREINADO_EM, vence_em: l.VENCE_EM
        }));
        if (ptw.length < 20) throw new Error('dados do portal incompletos');
        const pacote = { ptw, atualizadoEm, salvoEm: new Date().toISOString() };
        try { localStorage.setItem(PORTAL_CACHE_KEY, JSON.stringify(pacote)); } catch {}
        return { ...pacote, origem: 'portal' };
    } catch (erro) {
        console.warn('[PTW] Portal indisponível, usando último dado salvo:', erro);
        try {
            const salvo = JSON.parse(localStorage.getItem(PORTAL_CACHE_KEY) || 'null');
            if (salvo && Array.isArray(salvo.ptw)) return { ...salvo, origem: 'cache' };
        } catch {}
        return null;
    }
}

// Quem entra na matriz: todo colaborador ativo do portal com linha de PTW,
// exceto Hirenow, estagiários e aprendizes (mesma regra usada antes na planilha).
const CARGOS_FORA_DA_MATRIZ = /HIRENOW|ESTAGIARIO|ESTAGIÁRIO|APRENDIZ/i;

async function carregarSolicitantes() {
    const [base, portal] = await Promise.all([carregarJSON('solicitantes.json'), obterPTWDoPortal()]);
    const arquivo = Array.isArray(base) ? base : [];
    const areasPadrao = arquivo.find(i => (i.areas || []).length)?.areas || [];
    if (!portal) {
        window.__resumoFonte = { origem: 'arquivo', total: arquivo.length, atualizadoEm: '' };
        mostrarFonteDados(window.__resumoFonte);
        return arquivo;
    }
    // Enriquece com o nome completo do arquivo local. O cruzamento exige mesmo nome E mesma área,
    // para não confundir homônimos (ex.: dois "Lucas Lourenço Ferreira" em áreas diferentes).
    const porChave = {};
    arquivo.forEach(i => chavesPortal(i.nome).forEach(k => { (porChave[k] = porChave[k] || []).push(i); }));
    const achar = p => (porChave[normalizarNome(p.nome)] || []).find(i => normalizarNome(i.area) === normalizarNome(p.area)) || null;
    const dados = portal.ptw
        .filter(p => !CARGOS_FORA_DA_MATRIZ.test(p.cargo || ''))
        .map(p => {
            const antigo = achar(p);
            return {
                nome: antigo?.nome || String(p.nome || '').toUpperCase(),
                cargo: p.cargo || antigo?.cargo || '',
                area: p.area || antigo?.area || '',
                status: p.status, treinado_em: p.treinado_em, vence_em: p.vence_em,
                instrutor: antigo?.instrutor || '', idfixo: p.idfixo,
                areas: antigo?.areas?.length ? antigo.areas : areasPadrao
            };
        });
    const pendentes = dados.filter(d => String(d.status).toUpperCase() === 'PENDENTE').length;
    window.__resumoFonte = { origem: portal.origem, total: dados.length, pendentes, antes: arquivo.length, atualizadoEm: portal.atualizadoEm };
    mostrarFonteDados(window.__resumoFonte);
    return dados;
}

function mostrarFonteDados(r) {
    const alvo = document.querySelector('.tabela-container');
    if (!alvo || !document.getElementById('tabela-solicitantes') || document.getElementById('fonteDados')) return;
    const caixa = document.createElement('div');
    caixa.id = 'fonteDados';
    caixa.className = 'fonte-dados';
    const link = `<a href="${PORTAL_URL}" target="_blank" rel="noopener">Portal SHECard</a>`;
    if (r.origem === 'portal') {
        caixa.innerHTML = `<span class="ponto ok"></span><span>Lista e treinamento de PTW lidos ao vivo do ${link}${r.atualizadoEm ? ` · dados de ${esc(r.atualizadoEm)}` : ''} · ${r.total} colaboradores${r.pendentes ? `, ${r.pendentes} com PTW pendente` : ''}</span>`;
    } else if (r.origem === 'cache') {
        caixa.innerHTML = `<span class="ponto alerta"></span><span>${link} indisponível agora. Mostrando o último dado salvo${r.atualizadoEm ? ` (${esc(r.atualizadoEm)})` : ''}.</span>`;
    } else {
        caixa.innerHTML = `<span class="ponto alerta"></span><span>${link} indisponível. Mostrando os dados do arquivo local da matriz (podem estar desatualizados).</span>`;
    }
    alvo.parentNode.insertBefore(caixa, document.getElementById('toolbarSolicitantes') || alvo);
}

// Ao voltar para a aba depois de alguns minutos, recarrega para trazer o dado mais novo do portal
let ultimaCarga = Date.now();
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - ultimaCarga > 5 * 60 * 1000) window.location.reload();
});
