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

const palavras = [
  "OCEANO", "MONTANHA", "ELEFANTE", "ABACAXI", "BIBLIOTECA", "RELÂMPAGO", "AVENTURA", "VIAGEM", "MÚSICA", "PRAIA", "LIVRO", "PLANETA", "SORVETE", "CACHOEIRA", "GIRASSOL", "FLORESTA", "CINEMA", "FESTIVAL", "MISTÉRIO"
];

function sortearPalavra() {
    return palavras[Math.floor(Math.random() * palavras.length)];
}

let palavraSecreta = sortearPalavra();
let letrasDescobertas = Array(palavraSecreta.length).fill("_");

const wss = new WebSocketServer({ server });

// --- ESTADO DO JOGO ---
let letrasTentadas = [];
let jogadores = []; 
let turnoAtualIndex = 0; 
let jogoIniciado = false;
let fimDeJogoStatus = null; // "Vitória", "Derrota" ou null

function transmitirEstadoDoJogo() {
    let jogadorDaVez = null;
    let statusTexto = "Aguardando mais jogadores para iniciar (mínimo 2)...";

    // Filtra quem ainda está no jogo
    const jogadoresAtivos = jogadores.filter(j => !j.eliminado);

    if (jogoIniciado && jogadoresAtivos.length >= 2) {
        jogadorDaVez = jogadores[turnoAtualIndex];
        statusTexto = `Vez de: ${jogadorDaVez.nome}`;
    } else if (jogadores.length === 1) {
        statusTexto = "Aguardando segundo jogador...";
    }

    // Se todos ativos forem eliminados
    if (jogoIniciado && jogadoresAtivos.length === 0 && !fimDeJogoStatus) {
        fimDeJogoStatus = "Derrota (Todos foram eliminados)";
    }

    const estadoBase = {
        tipo: "ATUALIZACAO",
        palavra: letrasDescobertas.join(" "),
        tentativas: letrasTentadas.join(", "),
        jogadores: jogadores.map(j => `${j.nome}${j.eliminado ? " (Eliminado)" : ""}`),
        vezDe: statusTexto,
        jogoIniciado: jogoIniciado,
        seuTurno: false, 
        fimDeJogo: fimDeJogoStatus
    };

    wss.clients.forEach(client => {
        if (client.readyState === 1) {
            const dadosPersonalizados = { ...estadoBase };
            const vinculoJogador = jogadores.find(j => j.ws === client);
            
            if (jogoIniciado && jogadorDaVez && client === jogadorDaVez.ws && !fimDeJogoStatus) {
                dadosPersonalizados.seuTurno = true;
            }
            if (vinculoJogador && vinculoJogador.eliminado) {
                dadosPersonalizados.seuTurno = false;
                dadosPersonalizados.vezDe = "Você foi desclassificado!";
            }
            client.send(JSON.stringify(dadosPersonalizados));
        }
    });
}

function proximoTurno() {
    const jogadoresAtivos = jogadores.filter(j => !j.eliminado);
    if (jogadoresAtivos.length === 0) {
        fimDeJogoStatus = "Derrota (Todos foram eliminados)";
        return;
    }
    
    // Passa para o próximo índice válido e vivo
    do {
        turnoAtualIndex = (turnoAtualIndex + 1) % jogadores.length;
    } while (jogadores[turnoAtualIndex].eliminado);
}

wss.on('connection', (ws) => {
    let jogadorId = Math.random().toString(36).substring(2, 9);

    ws.on('message', (message) => {
        const pacote = JSON.parse(message.toString());

        if (pacote.tipo === "LOGIN") {
            const nomeDoJogador = pacote.nome.trim() || `Jogador_${jogadorId}`;
            jogadores.push({ id: jogadorId, nome: nomeDoJogador, ws: ws, eliminado: false });

            if (jogadores.filter(j => !j.eliminado).length >= 2 && !jogoIniciado) {
                jogoIniciado = true;
                turnoAtualIndex = 0;
            }
            transmitirEstadoDoJogo();
        }

        if (pacote.tipo === "PALPITE") {
            if (!jogoIniciado || fimDeJogoStatus) return;

            const jogadorDaVez = jogadores[turnoAtualIndex];
            if (!jogadorDaVez || ws !== jogadorDaVez.ws || jogadorDaVez.eliminado) return; 

            const palpite = pacote.letra.toUpperCase().trim();
            if (!palpite || palpite.length !== 1 || letrasTentadas.includes(palpite)) return;

            letrasTentadas.push(palpite);

            if (palavraSecreta.includes(palpite)) {
                for (let i = 0; i < palavraSecreta.length; i++) {
                    if (palavraSecreta[i] === palpite) letrasDescobertas[i] = palpite;
                }
                // Se completou a palavra por letras
                if (!letrasDescobertas.includes("_")) {
                    fimDeJogoStatus = `Vitória (Por letras)`;
                }
            }

            if (!fimDeJogoStatus) proximoTurno();
            transmitirEstadoDoJogo();
        }

        // --- NOVA LÓGICA DE CHUTAR PALAVRA COMPLETA ---
        if (pacote.tipo === "CHUTE_PALAVRA") {
            if (!jogoIniciado || fimDeJogoStatus) return;

            const jogadorDaVez = jogadores[turnoAtualIndex];
            if (!jogadorDaVez || ws !== jogadorDaVez.ws || jogadorDaVez.eliminado) return;

            const chuteCompleto = pacote.palavra.toUpperCase().trim();
            if (!chuteCompleto) return;

            if (chuteCompleto === palavraSecreta) {
                letrasDescobertas = palavraSecreta.split("");
                fimDeJogoStatus = `Vitória (${jogadorDaVez.nome} acertou!)`;
            } else {
                // Errou a palavra: ELIMINADO
                jogadorDaVez.eliminatedText = true; // flag interno
                jogadorDaVez.eliminado = true;
                console.log(`${jogadorDaVez.nome} errou a palavra e foi eliminado!`);
                proximoTurno();
            }
            transmitirEstadoDoJogo();
        }
    });

    ws.on('close', () => {
        const indexRemovido = jogadores.findIndex(j => j.ws === ws);
        if (indexRemovido !== -1) {
            jogadores.splice(indexRemovido, 1);
            if (jogadores.filter(j => !j.eliminado).length < 2) {
                // Opcional: reiniciar ou pausar, mantemos pausado se cair o quórum ativo
                jogoIniciado = false;
                turnoAtualIndex = 0;
            } else if (turnoAtualIndex >= jogadores.length) {
                turnoAtualIndex = 0;
            }
            transmitirEstadoDoJogo();
        }
    });
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor rodando em http://localhost:${PORT}`);
});