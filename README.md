# Clone local do Discord

Clone que roda inteiro na sua máquina, com a mesma arquitetura que observamos no cliente real:
casca Electron + cliente web + API REST + gateway WebSocket.

## Rodar

```bash
npm install
npm run build     # gera o cliente em web/dist
npm run desktop   # app desktop (Electron); sobe o servidor sozinho se ele não estiver rodando
```

Ou só no navegador: `npm start` e abra http://127.0.0.1:3001.
Desenvolvimento com recarga automática: `npm run dev` e abra http://localhost:5173
(para o desktop apontar para o Vite: `CLONE_URL=http://localhost:5173 npm run desktop`).

Usuário de teste: **admin** / **123**.

Para testar com duas pessoas, abra o app desktop e uma aba do navegador (ou duas abas: no
navegador o login fica em `sessionStorage`, então cada aba pode ser um usuário diferente).

### Testar com uma segunda máquina (rede local)

Nesta máquina (servidor):

1. `npm run build` (se o cliente mudou) e `npm run lan:abrir` — pede UAC e cria regras de firewall
   só para a sub-rede local (TCP 3001 e UDP do app de desenvolvimento). Não muda o perfil da rede.
2. `npm run start:lan` — o terminal mostra os endereços (`na rede: http://IP:3001`).
3. `npm run installer` gera `release/Clone-Local-teste-Setup.exe` já apontando para o IP desta
   máquina (ou `npm run installer -- http://IP:3001`). Só precisa gerar de novo se o app desktop mudar.
4. Para participar daqui também: `npm run desktop`.
5. Ao terminar: pare o servidor (Ctrl+C) e rode `npm run lan:fechar`. `npm run lan:status` mostra o estado.

Na segunda máquina: instale o `.exe` (não precisa de Node). Se o servidor não responder (IP mudou,
servidor desligado), o app mostra **Não foi possível conectar** com o endereço editável — digite o
novo (ex.: `192.168.0.10`, a porta 3001 é assumida) e ele reinicia já conectado. "Usar o padrão"
volta ao endereço gravado no instalador. Alternativa sem instalador (com o projeto e `npm install`):
`$env:CLONE_URL="http://IP:3001"; npm run desktop`.

Voz, câmera e tela vão direto entre as máquinas. Sem STUN/TURN configurado (o padrão), as duas
precisam estar na mesma rede. O app usa os IPs reais nos candidatos (desliga o mascaramento mDNS do
Chromium) e trata a origem `http://IP:3001` como segura para liberar microfone, câmera e tela. No
navegador, `http://IP:3001` não libera esses dispositivos (exige HTTPS); use o app desktop.

### Chamadas pela internet (STUN/TURN)

Para chamadas entre redes diferentes, o servidor entrega aos apps uma lista de servidores STUN/TURN
(rota `/api/voice/ice-servers`). Nada é usado sem configurar: nenhum servidor público é contatado por
padrão. Configure com variáveis de ambiente ao subir o servidor ou com o arquivo `ice.json` na pasta
de dados (`server/data/`, ou `DATA_DIR`), que é relido a cada chamada, sem reiniciar:

```json
{
  "stun": ["stun:turn.exemplo.com:3478"],
  "turn": ["turn:turn.exemplo.com:3478?transport=udp", "turn:turn.exemplo.com:3478?transport=tcp"],
  "secret": "o-mesmo-static-auth-secret-do-coturn"
}
```

| Variável / chave do `ice.json` | O que é |
| --- | --- |
| `STUN_URLS` / `stun` | Servidores STUN (`stun:host:porta`), separados por vírgula. Ajudam a atravessar o roteador. |
| `TURN_URLS` / `turn` | Servidores TURN (`turn:` ou `turns:`). Retransmitem a mídia quando a conexão direta falha. |
| `TURN_USERNAME` + `TURN_CREDENTIAL` / `username` + `credential` | Usuário e senha fixos do TURN. |
| `TURN_SECRET` / `secret` | Em vez da senha fixa: segredo do coturn (`use-auth-secret`). Cada usuário recebe uma senha temporária. |
| `TURN_TTL` / `ttl` | Validade da senha temporária em segundos (padrão 86400). O app renova na metade. |
| `ICE_TRANSPORT_POLICY` / `policy` | `relay` força tudo pelo TURN (para testar ou esconder os IPs). |

As variáveis de ambiente têm prioridade sobre o arquivo. Um TURN próprio comum é o
[coturn](https://github.com/coturn/coturn) com `use-auth-secret` e `static-auth-secret`. O STUN
público do Google (`stun:stun.l.google.com:19302`) também funciona, mas revela seu IP público ao Google.
Clicando em **Voz conectada** (painel de baixo), "Conexão de voz" mostra por pessoa se a conexão é
direta, por STUN ou retransmitida pelo TURN, e o ping.

### Discord de verdade (opcional)

Vincular a conta do Discord e conversar com contatos do Discord pelo app desktop. Sem as variáveis
abaixo, a página Conexões avisa que a integração não está configurada; o resto do app não muda.

1. Em <https://discord.com/developers/applications>, crie um aplicativo. Em **OAuth2**, copie o
   *Client ID* e o *Client Secret* e adicione o *Redirect* `http://127.0.0.1:3001/discord/callback`
   (troque pelo endereço do seu servidor, se for outro).
2. Opcional: em **Bot**, gere um token. Com ele, ao adicionar um contato pelo ID, o nome e o avatar
   vêm do Discord; sem ele, você digita o nome do contato.
3. Suba o servidor com as variáveis:

| Variável | O que é |
| --- | --- |
| `DISCORD_CLIENT_ID` + `DISCORD_CLIENT_SECRET` | Do aplicativo (OAuth2). Ficam só no servidor. |
| `DISCORD_REDIRECT_URI` | Opcional. Padrão: `<endereço do servidor>/discord/callback`; precisa ser igual ao cadastrado no portal. |
| `DISCORD_BOT_TOKEN` | Opcional. Só para buscar nome e avatar dos contatos (`GET /users/{id}`). |

No PowerShell, por exemplo: `$env:DISCORD_CLIENT_ID="…"; $env:DISCORD_CLIENT_SECRET="…"; npm start`.

## O que tem

- **App desktop**: janela sem moldura com barra de título própria (minimizar/maximizar/fechar),
  splash enquanto o servidor sobe, fechar → bandeja, instância única, tamanho/posição/zoom
  lembrados, menu de contexto com corretor ortográfico, links externos no navegador padrão,
  permissão de microfone e notificações só para o app.
- **Amigos**: abas Online / Todos / Pendente / Bloqueado / Adicionar amigo, coluna "Ativo agora",
  pedidos por nome de usuário, aceitar/ignorar/cancelar, remover amizade, bloquear/desbloquear.
- **Mensagens diretas**: lista na tela inicial, nova MD, fechar MD, contador de não lidas na barra de servidores.
- **Grupo de DM**: "Adicionar amigos à MD" no cabeçalho (numa DM individual cria um grupo novo; num
  grupo, adiciona), até 10 participantes, nome editável clicando nele, lista de membros com o dono,
  sair do grupo (X na lista), dono remove participantes, chamada em grupo e mensagens de sistema
  ("adicionou… ao grupo", "saiu do grupo", "alterou o nome do canal").
- **Mensagens**: barra ao passar o mouse (reagir, editar/responder, mais), menu de 3 pontos e clique
  direito com reações rápidas, Adicionar reação, Editar (inline; seta ↑ edita a última), Fixar/Desafixar,
  Responder (com menção ativável), Copiar texto, Marcar como não lida (divisor "NOVO"), Copiar link,
  Excluir e Copiar ID. "(editado)", reações embaixo da mensagem, resposta com a mensagem citada,
  "Mensagens fixadas" no cabeçalho (com "Pular") e mensagem de sistema "fixou uma mensagem".
  Fora de propósito: Apps, Falar mensagem e Denunciar.
- **Conversas (threads)**: "Criar conversa" na barra da mensagem ou no menu (a conversa tem o mesmo id
  da mensagem, como no Discord) ou pelo botão "Conversas" do cabeçalho (sem mensagem de origem: o canal
  ganha o aviso "iniciou uma conversa"). Abre num painel ao lado do canal ou em tela cheia (pela barra
  lateral), prévia embaixo da mensagem com contagem e última mensagem, lista de conversas ativas e
  arquivadas, conversas de que você participa embaixo do canal na barra lateral. Entrar/sair, editar
  nome, arquivar (também automático após 1 hora, 24 horas, 3 dias ou 1 semana sem mensagens; mandar
  mensagem desarquiva), bloquear e excluir. Seguem as permissões do canal de origem.
- **Pesquisa**: caixa "Buscar" no cabeçalho do canal e da DM com os filtros do Discord em português
  (`de:`, `menciona:`, `tem:` link/arquivo/imagem/vídeo/som, `antes:`, `durante:`, `depois:`
  (dd/mm/aaaa, hoje, ontem), `em:` canal ou conversa, `fixado:` sim/não) e sugestões enquanto digita.
  Não diferencia acentos e aceita "frases entre aspas". Resultados à direita, agrupados por canal,
  mais recentes ou mais antigos, 25 por página; clicar pula até a mensagem. Só procura nos canais que
  você vê; NSFW só ao filtrar um canal com restrição de idade já liberado.
- **Escrever mensagens**: markdown do Discord (negrito, itálico, sublinhado, riscado, `código`, blocos
  de código, citações `>` e `>>>`, títulos `#`, subtexto `-#`, listas, `||spoiler||`, `[texto](link)`,
  `\` para escapar) e emojis grandes quando a mensagem só tem emojis. "Fulano está digitando…"
  embaixo do campo. Autocompletar de `@membro` (com `@everyone`/`@here` em servidor), `#canal` e
  `:emoji`, com setas, Tab/Enter e Esc. Botão de emoji no campo. O rascunho fica guardado por canal.
- **Emojis personalizados**: aba **Emoji** nas configurações do servidor (permissão "Gerenciar
  expressões"): enviar PNG, JPEG, GIF ou WebP de até 256 KB (imagens maiores que 128 px são reduzidas;
  GIF fica animado), renomear na própria lista e excluir, com quem enviou cada um. Até 50 estáticos e
  50 animados por servidor. Usar com `:nome:` (autocompletar e seletor de emoji, com uma seção por
  servidor) em mensagens e reações; os emojis de todos os seus servidores valem em qualquer canal.
  Na mensagem vão como `<:nome:id>`, como no Discord, e quem não está no servidor do emoji também vê.
  Emoji excluído aparece como `:nome:`. Entram no registro de auditoria.
- **Prévias de links**: o servidor abre os links da mensagem (até 5) e mostra um cartão com site,
  título, descrição e imagem (tags Open Graph), ou a própria imagem quando o link é de uma imagem
  (aí o texto do link some, como no Discord). A prévia chega alguns segundos depois da mensagem.
  `<link>`, links em código e em spoiler não ganham prévia; o autor (ou quem gerencia mensagens)
  pode "Remover prévias" no X. As imagens passam pelo servidor, então os apps não acessam o site de
  terceiros. O servidor só acessa endereços públicos da internet (nunca a rede local, `localhost` ou
  o próprio computador, nem por redirecionamento). Para desligar: `LINK_PREVIEWS=0`.
- **Anexos**: botão +, arrastar e soltar (Shift ao soltar envia direto) ou colar. Até 10 arquivos de
  até 10 MB, com prévia, spoiler e renomear antes de enviar, e barra de progresso com cancelar. Colar
  um texto que passa de 2000 caracteres vira `message.txt`. Na mensagem: imagens em mosaico (clique
  abre o visualizador), vídeo e áudio com player, e os demais como cartão de download. Mesmo fluxo
  do Discord: `POST /channels/:id/attachments`, `PUT` do arquivo e a mensagem cita o upload.
- **Chamada individual na DM**: botão de ligar no cabeçalho, área de chamada com os dois avatares
  (toque com ondas, anel de fala, selo de mudo), popup de chamada recebida (atender/recusar), toques
  de "chamada recebida" e "chamando…", "Chamar" de novo, toque expira em 45 s, e mensagem de sistema
  ("iniciou uma chamada que durou…", "Você perdeu uma chamada de…"). Mesmo protocolo do Discord:
  `CALL_CREATE`/`CALL_UPDATE`/`CALL_DELETE`, `POST /channels/:id/call/ring` e `/call/stop-ringing`.
- **Servidores**: criar (com ícone) / entrar por convite, menu do servidor, categorias recolhíveis,
  canais de texto e voz, tópico do canal, não lidas e menções, lista de membros agrupada por cargo.
  Banner no topo da lista de canais e mensagem aleatória de boas-vindas (tipo 7) no canal de sistema.
- **Convites com validade e limite de usos**: em "Convidar pessoas" > "Editar convite" dá para escolher
  quando expira (30 min a 7 dias, ou nunca; o padrão é 7 dias) e quantas vezes pode ser usado (1 a 100,
  ou sem limite). Vencidos ou esgotados deixam de valer. Em Configurações > Convites aparecem os usos
  (ex.: 3/10) e quanto falta para expirar.
- **Clonar canal**: clique direito no canal > "Clonar canal" cria uma cópia logo abaixo dele, com o
  mesmo tópico, modo lento, restrição de idade, categoria e permissões (as permissões só com "Gerenciar cargos").
- **Pastas de servidores**: na barra da esquerda, soltar um servidor no meio de outro cria uma pasta
  (soltar no meio da pasta põe dentro; acima/abaixo reordena). Fechada mostra as miniaturas e soma
  não lidas e menções; clicar abre. Clique direito: "Configurações da pasta" (nome e cor) e "Desfazer
  pasta". Ordem e pastas ficam salvas na conta (`guild_folders`, como no Discord).
- **Categorias e canais**: criar categoria, criar canal dentro dela (o canal nasce sincronizado com
  as permissões da categoria), "Canal privado" / "Categoria privada" com a escolha de membros e cargos,
  arrastar para reordenar canais e categorias (e servidores na barra da esquerda, salvo na conta),
  clique direito em canal, categoria e área vazia, cadeado nos privados e alerta nos com restrição de idade.
- **Permissões por canal (overwrites)**: mesmo cálculo do Discord (@everyone → cargos → membro;
  sem "Ver canal", nada vale). Quem perde acesso deixa de receber o canal e as mensagens na hora
  (`CHANNEL_CREATE`/`CHANNEL_DELETE` só para quem ganhou ou perdeu). Tela "Permissões" com
  sincronizar com a categoria, canal privado e permissões avançadas (✗ / ⁄ / ✓).
- **Modo lento e restrição de idade**: modo lento de 5 s a 6 h (contador no compositor; quem gerencia
  o canal ou as mensagens não espera; o servidor responde 429 com `retry_after`) e canal com
  restrição de idade com a tela de confirmação.
- **Apelidos**: "Editar perfil do servidor" no menu do servidor, "Alterar apelido" no clique direito
  do membro (Alterar apelido / Gerenciar apelidos). O apelido aparece nas mensagens, menções, lista
  de membros, voz e notificações.
- **Configurações de usuário**: Minha conta (nome de usuário, senha, desativar e excluir a conta), Perfis (nome exibido, avatar,
  cor do banner, sobre mim, com prévia), Aparência (claro/escuro/ônix, compacto, fonte, zoom),
  Voz e vídeo (dispositivos, volume, teste de microfone, sensibilidade, processamento),
  Notificações, Atalhos de teclado, Sair.
- **Desativar e excluir a conta** (pedem a senha; quem é dono de servidor precisa transferi-lo ou excluí-lo antes):
  desativar encerra as sessões e a pessoa fica offline; ao entrar de novo o app pergunta se quer
  reativar. Excluir tira a pessoa de servidores e grupos, desfaz amizades, pedidos e bloqueios, apaga
  as notas e anonimiza o perfil; as mensagens ficam como "Usuário excluído" e o nome de usuário fica livre.
- **Configurações do servidor**: Visão geral (ícone, nome, canal de mensagens do sistema, boas-vindas,
  banner), Cargos (cor, exibir separadamente, permissões, membros, ordem), Registro de auditoria
  (filtros por usuário e ação, detalhes de cada mudança, atualiza em tempo real), Membros (cargos,
  apelido, expulsar, banir), Convites, Banimentos, Excluir servidor.
- **Transferir propriedade**: o dono abre o menu de um membro (clique direito na lista de membros ou
  "⋮" em Configurações > Membros) > "Transferir propriedade", marca a confirmação e pronto. O novo dono
  passa a ter controle total, todos veem a coroa mudar na hora e a troca fica no registro de auditoria.
- **Configurações do canal e da categoria**: nome, tópico, modo lento, restrição de idade,
  Permissões, excluir.
- **Discord de verdade** (opcional, veja "Discord de verdade" acima):
  - *Conexões* (Configurações de usuário): "Vincular" abre a autorização oficial do Discord (OAuth2,
    só o escopo `identify`). Fica guardado o id, o nome e o avatar; o token do Discord é revogado na
    hora. O perfil mostra a conexão, como no Discord.
  - *Contatos do Discord*: em Amigos > Adicionar amigo, pelo ID do usuário no Discord. Aparecem em
    Amigos > Todos e em Mensagens diretas junto dos demais, com a logo do Discord ao lado do nome
    (sem status: o Discord não informa). Clique direito/"⋮": editar nome, atualizar, remover.
  - *Conversa*: no app desktop, abrir o contato mostra o site do Discord na área do chat (sessão
    própria e salva: entra uma vez, com QR code ou senha, e o login fica no app). Na primeira vez abre
    o perfil da pessoa ("Enviar mensagem"); depois, direto a DM. Barra de servidores e coluna de
    canais do Discord ficam escondidas (`desktop/src/discord-theme.css`). "Sair do Discord" em
    Conexões apaga essa sessão. No navegador, o contato abre o Discord em outra aba.
- **Status**: Online, Ausente, Não perturbe (silencia notificações), Invisível. Status personalizado
  (emoji padrão ou personalizado de um servidor seu, e texto; "Limpar após" hoje / 4 horas / 1 hora / 30 minutos / não limpar) no menu do painel do
  usuário; aparece na lista de membros, nas DMs, nos amigos e no perfil, e some quando a pessoa está
  offline ou invisível.
- **Perfil**: popout com status personalizado, nota e "Ver perfil completo" (também clicando no avatar,
  no nome da DM e em "Perfil" no clique direito do membro). O perfil completo tem Sobre mim, membro
  desde (no app e no servidor), nota pessoal (só você vê, até 256 caracteres) e as abas de servidores
  e amigos em comum.
- **Voz**: mudo, ensurdecer, detecção de voz com anel verde, sons de entrar/sair. Volume de saída até
  200%. **Pressione para falar** em Voz e vídeo → Modo de entrada: atalho gravado (tecla ou botão do meio
  ou lateral do mouse) e atraso ao soltar (0 a 2 s, padrão 20 ms). No desktop (Windows) o atalho funciona
  com o app fora de foco, como no Discord (lê só a tecla escolhida); no navegador, só com a aba em foco.
  Conexão caída reconecta sozinha (até 5 tentativas). Clique direito em quem está na chamada (lista do canal, membros ou bloco da chamada): "Volume do
  usuário" de 0 a 200% e "Silenciar" só para você (ícone vermelho ao lado do nome e sem anel de fala);
  se a pessoa está transmitindo, também "Volume da transmissão" e "Silenciar transmissão" (ou o botão de
  som no canto do bloco da tela). Fica salvo neste dispositivo, como no Discord.
- **Vídeo e tela**: câmera e compartilhamento de tela na chamada de DM/grupo e no canal de voz do
  servidor (que abre na área principal com a grade de participantes). Botão de chamada de vídeo no
  cabeçalho da DM, Câmera/Tela no painel "Voz conectada", clique no bloco para ampliar, duplo clique
  para tela cheia, selo "Ao vivo" e ícone de câmera na lista do canal. No desktop, o seletor de
  "Compartilhar tela" (Aplicativos/Telas, 15/30/60 FPS); no navegador, o seletor do próprio navegador.
  No desktop (Windows), "Compartilhar áudio" no seletor leva o som do sistema junto com a tela, em
  estéreo e sem o processamento de voz; o som do próprio app (as vozes da chamada) fica de fora, então
  ninguém ouve eco. No navegador, a opção de áudio é a do seletor do navegador. Em Voz e vídeo: escolha
  da câmera e "Testar vídeo".
- **Layouts da chamada** (mesmo modelo do Discord): na DM, arrastar a borda de baixo da chamada ajusta
  a altura (de 230 px até a altura do canal menos 200; fica salva). Com vídeo, "Ocultar chat" faz a
  chamada ocupar o canal e "Tela cheia" põe o app inteiro em tela cheia (Esc volta ao layout anterior).
  O botão de tela cheia de um bloco (ou duplo clique) destaca aquela câmera/tela e entra em tela cheia.
  A tela que outra pessoa começa a transmitir vai sozinha para o destaque. Os controles somem após 2 s
  parado.

Atalhos: `Ctrl+K` busca rápida, `Ctrl+Shift+M` mudo, `Ctrl+Shift+D` ensurdecer, `Esc` fecha
configurações e modais; no desktop, `Ctrl+R` recarrega, `Ctrl+Shift+I` abre o DevTools e
`Ctrl +/-/0` muda o zoom.

## Arquitetura (e o equivalente no Discord)

| Clone | Discord |
|---|---|
| `desktop/src/main.js` — processo principal do Electron | `app.asar` (janela, bandeja, IPC `DISCORD_*`) |
| `desktop/src/preload.js` — `window.CloneNative` | `window.DiscordNative` via contextBridge |
| `desktop/src/discord-view.js` — o site do Discord numa `WebContentsView` (sessão `persist:discord`) | — |
| `server/src/discord.js` — OAuth2 (`identify`) e contatos do Discord | OAuth2 / Connections |
| `server/src/rest.js` — REST em `/api` | `discord.com/api/v9` |
| `server/src/gateway.js` — WebSocket `/gateway`, ops 0/1/2/3/4/10/11 | `wss://gateway.discord.gg` com os mesmos opcodes |
| `READY`, `GUILD_*`, `CHANNEL_*`, `MESSAGE_*`, `RELATIONSHIP_*`, `PRESENCE_UPDATE`… | mesmos nomes de eventos |
| Relações tipo 1/2/3/4 (amigo, bloqueado, recebido, enviado) | mesmos tipos |
| `server/src/permissions.js` — bits de permissão, `@everyone` com o id do servidor | mesmos bits e convenção |
| `server/src/snowflake.js` | IDs Snowflake (mesma época, 2015-01-01) |
| `server/src/db.js` — SQLite (WebAssembly) com migrações | Cassandra/ScyllaDB no servidor |
| `web/src/lib/store.js` — store Flux alimentado pelo gateway | Dispatcher + Stores do cliente web |
| `web/src/lib/voice.js` — WebRTC em malha, sinalização pelo op 30 | WebSocket de voz separado + SFU próprio |

Diferenças assumidas: a atualização de cargos chega num evento único `GUILD_ROLES_UPDATE`
(o Discord manda um evento por cargo), e as configurações de aparência/voz ficam salvas no
dispositivo (`localStorage`), não na conta.

## Banco de dados

Fica em `server/data/clone.db`. O esquema é versionado por `PRAGMA user_version` e migrado
automaticamente ao subir o servidor; a cópia `clone.db.bak-antes-v1` é o banco antes da
primeira migração. Os anexos ficam em `server/data/attachments/` (um diretório por arquivo).
As imagens dos emojis personalizados ficam no próprio banco (somem junto com o servidor), e
`server/data/media-secret` é a chave que assina os endereços das imagens das prévias de links.
Só imagem, vídeo e áudio abrem no navegador; os demais tipos são sempre servidos como download.

## Limitações conhecidas

- Discord de verdade: a lista de amigos do Discord não é importada (o OAuth do Discord só libera
  `relationships.read` com aprovação; ler pela sessão logada seria "self-bot", proibido nos Termos
  e com risco de banimento). Por isso os contatos entram pelo ID e não têm status. O tema que esconde
  partes do site do Discord é uma modificação visual do cliente, que os Termos do Discord não permitem
  (é tolerada na prática, como o BetterDiscord, mas o risco existe); ele usa os nomes de classe do
  Discord, que mudam com as atualizações, e pode parar de esconder algo até ser ajustado. Menus e
  janelas do app escondem a conversa do Discord enquanto estão abertos (a view nativa fica por cima).

- Excluir a conta é na hora (sem os 14 dias do Discord para desistir).
- Sem logo própria por enquanto: o botão de início usa um ícone genérico e a bandeja um círculo.
- Voz P2P em malha: boa para poucas pessoas na mesma rede. Para mais gente, troque por um SFU (LiveKit, mediasoup).
- STUN/TURN: o clone não traz um servidor TURN; para chamadas pela internet configure um (veja acima).
- Pressione para falar fora de foco: só no Windows, e pode não detectar a tecla quando o app em foco
  roda como administrador (o mesmo problema do Discord; não testado aqui). Atalho de uma tecla só,
  sem combinações.
- Blocos de código sem cores de sintaxe. Dois emojis com o mesmo nome em servidores diferentes: `:nome:` usa o do servidor atual (ou o
  primeiro da barra); escolher pelo seletor não desfaz o empate.
- Prévias de links: sem player de vídeo (YouTube etc. viram cartão com a imagem) e sem prévias de
  sites da rede local. Ficam guardadas na mensagem; editar o texto busca de novo.
- Som da tela: no desktop só no Windows, e é o som do sistema inteiro (menos o do app), mesmo ao
  compartilhar uma única janela — o Discord captura só o som daquele aplicativo.
- Conversas: só as públicas (sem conversas privadas nem canais de fórum). O clone não tem os bits de
  permissão de 64 bits do Discord, então criar e falar em conversas segue "Enviar mensagens", e
  gerenciá-las (bloquear, excluir, editar as dos outros) segue "Gerenciar mensagens" ou "Gerenciar canais".
- Pesquisa sem ordenação por relevância e sem `tem: incorporação`.
- Permissões de voz além de "Conectar" (falar, vídeo, mutar outros) não existem: a mídia é P2P e
  o servidor não teria como impor. Convites são do servidor, não de um canal.
- Vídeo em malha: cada um envia sua câmera/tela para cada participante, então pesa com muita gente.
- Sem TLS: tráfego em `http`/`ws` e mensagens gravadas em texto puro no banco.
- O servidor escuta só em `127.0.0.1` (`npm run start:lan` escuta na rede); no navegador o microfone
  exige HTTPS fora de `localhost` — use o app desktop.
- O instalador (`npm run installer`) é só para teste: aponta fixo para um servidor da rede local.
