const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = 8080;

const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url === '/index.html') {
        fs.readFile(path.join(__dirname, 'index.html'), (err, content) => {
            if (err) { res.writeHead(500); res.end('Erro'); }
            else { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(content, 'utf-8'); }
        });
    } else { res.writeHead(404); res.end('Não encontrado'); }
});

const wss = new WebSocketServer({ server });

// --- ESTADO DO JOGO ---
const palavraSecreta = "NODEJS";
let letrasDescobertas = Array(palavraSecreta.length).fill("_");
let letrasTentadas = [];
const maxErros = 6;
let erros = 0;

// Gerenciamento de Jogadores e Partida
let jogadores = []; 
let turnoAtualIndex = 0; 
let jogoIniciado = false; // Controla se a partida já começou

function transmitirEstadoDoJogo() {
    let jogadorDaVez = null;
    let statusTexto = "Aguardando mais jogadores para iniciar (mínimo 2)...";

    // Se o jogo já começou, define de quem é a vez
    if (jogoIniciado && jogadores.length >= 2) {
        jogadorDaVez = jogadores[turnoAtualIndex];
        statusTexto = `Vez de: ${jogadorDaVez.nome}`;
    } else if (jogadores.length === 1) {
        statusTexto = "Aguardando segundo jogador...";
    }

    const estadoBase = {
        tipo: "ATUALIZACAO",
        palavra: letrasDescobertas.join(" "),
        tentativas: letrasTentadas.join(", "),
        erros: erros,
        maxErros: maxErros,
        jogadores: jogadores.map(j => j.nome),
        vezDe: statusTexto,
        jogoIniciado: jogoIniciado,
        seuTurno: false, 
        fimDeJogo: erros >= maxErros ? "Derrota" : (!letrasDescobertas.includes("_") ? "Vitória" : null)
    };

    // Envia o estado customizado para cada cliente
    wss.clients.forEach(client => {
        if (client.readyState === 1) {
            const dadosPersonalizados = { ...estadoBase };
            
            // Só ativa o turno se o jogo de fato começou e se for o cliente correto
            if (jogoIniciado && jogadorDaVez && client === jogadorDaVez.ws) {
                dadosPersonalizados.seuTurno = true;
            }
            client.send(JSON.stringify(dadosPersonalizados));
        }
    });
}

function proximoTurno() {
    if (jogadores.length < 2) return;
    turnoAtualIndex = (turnoAtualIndex + 1) % jogadores.length;
}

wss.on('connection', (ws) => {
    let jogadorId = Math.random().toString(36).substring(2, 9);

    ws.on('message', (message) => {
        const pacote = JSON.parse(message.toString());

        // 1. AÇÃO DE LOGIN
        if (pacote.tipo === "LOGIN") {
            const nomeDoJogador = pacote.nome.trim() || `Jogador_${jogadorId}`;
            
            // O primeiro a entrar entra no índice 0, o segundo no índice 1, etc.
            jogadores.push({ id: jogadorId, nome: nomeDoJogador, ws: ws });
            console.log(`${nomeDoJogador} entrou na sala.`);

            // Condição para iniciar o jogo: ter pelo menos 2 jogadores e o jogo não ter começado
            if (jogadores.length >= 2 && !jogoIniciado) {
                jogoIniciado = true;
                turnoAtualIndex = 0; // O primeiro que entrou (índice 0) começa jogando
                console.log("Jogo iniciado! O primeiro jogador começa.");
            }
            
            transmitirEstadoDoJogo();
        }

        // 2. AÇÃO DE PALPITE
        if (pacote.tipo === "PALPITE") {
            // Se o jogo não começou, ninguém pode chutar
            if (!jogoIniciado) return;

            const jogadorDaVez = jogadores[turnoAtualIndex];
            if (!jogadorDaVez || ws !== jogadorDaVez.ws) return; 

            const palpite = pacote.letra.toUpperCase().trim();
            if (!palpite || palpite.length !== 1 || letrasTentadas.includes(palpite)) return;

            letrasTentadas.push(palpite);

            if (palavraSecreta.includes(palpite)) {
                for (let i = 0; i < palavraSecreta.length; i++) {
                    if (palavraSecreta[i] === palpite) letrasDescobertas[i] = palpite;
                }
            } else {
                erros++;
            }

            // Passa a vez para o próximo após o chute (independente de acertar ou errar)
            proximoTurno();
            transmitirEstadoDoJogo();
        }
    });

    ws.on('close', () => {
        const indexRemovido = jogadores.findIndex(j => j.ws === ws);
        if (indexRemovido !== -1) {
            console.log(`${jogadores[indexRemovido].nome} saiu.`);
            jogadores.splice(indexRemovido, 1);
            
            // Se restou menos de 2 jogadores, pausa o jogo até alguém entrar de novo
            if (jogadores.length < 2) {
                jogoIniciado = false;
                turnoAtualIndex = 0;
                console.log("Jogadores insuficientes. Jogo pausado.");
            } else if (turnoAtualIndex >= jogadores.length) {
                turnoAtualIndex = 0;
            }
            
            transmitirEstadoDoJogo();
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor atualizado rodando em http://192.168.100.35:${PORT}`);
});