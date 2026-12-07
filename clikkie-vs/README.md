# StagePulse VS

Sistema Web / PWA de reprodução de **VS (Virtual Soundcheck / Playback)**, metrônomo de alta precisão com **guias de voz (*voice cues*)** e **gestão automatizada de setlists** para ensaios e apresentações ao vivo.

Projetado para rodar diretamente no navegador com arquitetura *Offline-First*, substituindo setups pesados no palco por uma interface leve, responsiva e de alto contraste.

---

## 1. Visão Geral & Propósito

* **Objetivo:** Centralizar o controle de andamento (BPM), estrutura da música (Intro, Verso, Refrão, Ponte, Solo, Outro), guias faladas e faixas de VS em uma esteira contínua orientada pela setlist montada.
* **Cenário de Uso:** Ensaios de banda, estudo individual de repertório e apresentações ao vivo em celulares, tablets ou notebooks.

---

## 2. Escopo & Limites Técnicos

Para garantir estabilidade e baixa latência dentro dos limites reais dos navegadores modernos, este projeto segue fronteiras técnicas rígidas:

### O que o sistema FAZ
* **100% Web-Native & Offline-First:** Músicas, mapas de tempo, seções e setlists ficam salvos localmente no navegador via `IndexedDB`, funcionando sem conexão com a internet no palco.
* **Roteamento Estéreo Inteligente (`Split L/R`):**
  * **Modo Palco (`LIVE_SPLIT`):** Canal Esquerdo (`L`) envia Metrônomo + *Voice Cues* exclusivamente para o retorno/fone da banda; Canal Direito (`R`) envia o VS/Playback em mono para a mesa de som (P.A.).
  * **Modo Ensaio (`REHEARSAL_MIX`):** Mixa clique, guias e VS centralizados (`L+R`) para fones comuns ou caixas de ensaio.
* **Automação de Setlist:** Passagem contínua e configurável entre músicas sem depender de acionamento manual a cada faixa.
* **Portabilidade:** Exportação e importação de setlists e configurações em pacotes locais para backup ou compartilhamento entre integrantes.

### O que fica FORA do escopo
* Roteamento multicanal USB avançado (4, 6 ou 8+ saídas físicas separadas).
* Sincronização em tempo real via rede/WebSocket entre múltiplos aparelhos simultâneos.
* *Pitch-shift* ou *time-stretch* de arquivos de áudio em tempo real durante o show.
* Mixagem simultânea de múltiplos *stems* pesados por música (cada faixa utiliza **1 arquivo de áudio de VS**).

---

## 3. Stack Tecnológica

* **Framework:** React 18+ com TypeScript e Vite
* **Estilização:** Tailwind CSS (tema escuro de alto contraste voltado para leitura em palco)
* **Motor de Áudio:** Web Audio API nativa (zero bibliotecas externas de áudio)
* **Banco de Dados Local:** Dexie.js (`IndexedDB`)
* **PWA & Recursos do Navegador:** `vite-plugin-pwa`, *Screen Wake Lock API* e suporte a atalhos de teclado / *Web MIDI API*

---

## 4. Regras de Arquitetura e Código

Estas regras devem ser respeitadas em toda implementação e refatoração do repositório:

1. **Desacoplamento Total entre UI e Áudio:** Componentes React nunca controlam o tempo musical diretamente. Todo o agendador (*scheduler*) e roteamento ficam isolados em `src/audio/AudioEngine.ts`.
2. **Relógio de Alta Precisão:** Utilizar exclusivamente `AudioContext.currentTime` combinado com *Lookahead Scheduling* para agendar batidas, mudanças de BPM e *voice cues*. **Nunca** utilizar `setInterval` ou `setTimeout` como relógio musical.
3. **Pré-carregamento em Segundo Plano (*Buffer Pre-fetch*):** Enquanto a faixa atual está em execução, o motor deve decodificar (`decodeAudioData`) o áudio da próxima música da setlist na memória para evitar atrasos na virada.
4. **Metrônomo Sintetizado:** Os cliques devem ser gerados via osciladores nativos (`OscillatorNode`) com acentuação clara no tempo 1 de cada compasso, evitando latência de carregamento de samples externos.

---

## 5. Regras de Negócio (Setlist & Palco)

### Modos de Transição entre Músicas
Cada item dentro de uma setlist define como o sistema deve se comportar ao término da faixa:

* **`ATTACCA` (Direto / 0s):** Emenda imediata no último compasso da música atual, iniciando o *count-in* ou o tempo 1 da próxima música no novo BPM sem silêncio.
* **`TIMER` (Pausa Programada):** Inicia uma contagem regressiva configurável (ex: `15s`) e dispara automaticamente o *count-in* da próxima música nos últimos 4 tempos desse intervalo.
* **`HOLD` (Espera Manual):** Carrega a próxima música engatilhada na tela com o novo BPM em destaque e aguarda comando explícito (toque, barra de espaço ou pedal) para iniciar.

### Guias de Voz (*Pre-Cues*)
* As guias de voz devem ser disparadas **1 compasso antes** do início de cada seção (`startBar - 1`), dando tempo de reação para a banda (ex: *"Refrão, 2, 3, 4"*).

### Diretrizes de Interface (`StageView`)
* Tipografia grande, alto contraste e hierarquia visual clara (seção atual, pulso do compasso e próxima música).
* Proibido exibir modais bloqueantes ou pop-ups de confirmação durante a reprodução ativa.
* Manter o *Screen Wake Lock* ativo enquanto o modo palco ou ensaio estiver em execução.

---

## 6. Estrutura de Pastas

```text
src/
├── audio/          # Motor Web Audio API, Lookahead Scheduler, sintetizador de clique e Split L/R
├── db/             # Configuração do Dexie.js (IndexedDB), repositórios e exportação/importação
├── types/          # Interfaces TypeScript (Track, Section, TempoMap, Setlist, SetlistItem)
├── hooks/          # Hooks para WakeLock, atalhos de teclado/MIDI e estado reativo do player
├── components/     # StageView, SetlistBuilder, TrackEditor, AudioMixer e navegação
└── utils/          # Conversores de compassos/tempo, cálculos de duração e validadores