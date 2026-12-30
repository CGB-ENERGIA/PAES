# PAES · Programa de Acompanhamento de Equipamento de Segurança

Aplicação Svelte + Bun para consulta de materiais de segurança (EPI/EPC) por tipo de equipe e registro de blitz estática, com dashboard mensal.

## Stack

- Frontend: Svelte 5 + Vite, animações com GSAP
- Backend: Bun (`Bun.serve`)
- Banco: Supabase (Postgres), acessado só pelo servidor com a chave `service_role`
- Materiais: ficam na tabela `materiais_itens` e são editados na aba **Materiais**. O arquivo `src/lib/data/materiais.json` (gerado a partir de `Estrutura de referencia cgb 2026.xlsx`) só faz a carga inicial e serve de reserva quando o app de campo ainda não conseguiu a lista pela API.

## 1. Configurar o Supabase

1. Crie um projeto no painel do Supabase.
2. Crie o esquema: abra **SQL Editor**, cole o conteúdo de `supabase/migrations/20261030000000_schema.sql` e execute. A migração é idempotente, então pode rodar de novo sem problemas.
3. Copie `.env.example` para `.env` e preencha:
   - `SUPABASE_URL`: em **Project Settings > API**, o campo *Project URL*.
   - `SUPABASE_SERVICE_ROLE_KEY`: em **Project Settings > API**, a chave *service_role*.

A chave `service_role` ignora as regras de acesso do banco. Ela fica só no `.env` do servidor e nunca deve ir para o frontend ou para o repositório. O `.env` já está no `.gitignore`.

## 2. Rodar

Desenvolvimento (dois terminais):

```bash
bun install
bun run dev:api
```

```bash
bun run dev
```

Acesse http://localhost:5173 (o Vite encaminha `/api` para a porta 3000).

Produção:

```bash
bun install
bun run build
bun run start
```

Acesse http://localhost:3000. A porta pode ser trocada com `PORT` no `.env`.

## 3. Acesso e usuários

O sistema exige login. Não há cadastro público: os usuários são criados pelo terminal.

```bash
bun run usuario:criar <login> "<nome completo>"
```

A senha vem da variável `CEM_SENHA` ou, se ela não existir, da primeira linha da entrada padrão. Ela nunca é passada como argumento. A senha precisa ter pelo menos 8 caracteres. O login não diferencia maiúsculas de minúsculas.

### Perfis

| Perfil | O que pode |
| --- | --- |
| Proprietário | Tudo, inclusive a página **Usuários** (criar usuários e definir o perfil de cada um) e a área de **Estoque**. Hoje são `italo.fontes@cgbengenharia.com.br` e `talison.sousa@cgbengenharia.com.br`, definidos por migração; a página não cria proprietários. |
| Administrador | Todas as funcionalidades do sistema, menos a página Usuários: equipes, colaboradores, importações, exclusão de blitz (com as fotos dela) e resolução de pendências. |
| Usuário | Só consulta: vê Dashboard, Blitzes, Controle, Materiais e Equipes, e exporta planilhas, sem alterar nada. |

O servidor impõe os perfis em toda rota: quem só consulta recebe 403 em qualquer alteração, e só o proprietário acessa `/api/usuarios` e `/api/estoque`. Esconder botões e abas no painel é conforto, não proteção.

As colunas vêm de duas migrações, nesta ordem: `20261107100000_usuarios_perfil.sql` (admin, ativo) e `20261107120000_usuarios_proprietario.sql` (proprietario). Para tornar outra pessoa proprietária, rode no SQL Editor `20261116100000_usuarios_proprietario_talison.sql` (Talison Sousa), ou copie o `update` dela trocando o login. Enquanto elas não rodam, o login continua funcionando como antes: sem as colunas, todos entram como administrador; só com a primeira, quem era admin ainda abre a página Usuários.

### Página Usuários (só o proprietário)

Criar, editar nome, login e perfil, redefinir senha (informada ou gerada, mostrada uma única vez), desativar, reativar e excluir.

- Um proprietário não é rebaixado, desativado nem excluído, e ninguém mexe nele além dele mesmo: nem editar, nem redefinir a senha. Com dois proprietários, um não assume a conta do outro.
- Redefinir a senha ou desativar um usuário encerra as sessões abertas dele. Na própria conta, a sessão atual é mantida.
- O script `usuario:criar` continua valendo e cria usuários comuns (só consulta, até um administrador promover).

- A sessão dura 12 horas e fica em cookie `HttpOnly`.
- Após 5 falhas de senha para o mesmo login, o acesso fica bloqueado por 15 minutos. O bloqueio fica na memória do servidor.

## Catálogo de materiais

A lista de EPI e EPC por tipo de equipe fica no banco (migração `supabase/migrations/20261108100000_catalogo_materiais.sql`). Na primeira consulta com a tabela vazia, o servidor carrega os 224 itens do arquivo, com os mesmos números que as blitz já gravadas usam.

- A aba **Materiais** tem os tipos de equipe à esquerda e os materiais do escolhido à direita. **Todos os materiais** mostra e busca no catálogo inteiro, com quantos tipos usam cada um ("Nenhum tipo" aparece em destaque). Em cada tipo, o topo mostra quanto custa o EPI de cada colaborador e o EPC da equipe (preço do catálogo × quantidade).
- Tocar num material abre a **ficha** dele (`FichaMaterial.svelte`), com preço, tempo útil e a quantidade em cada tipo. **Administradores** editam ali mesmo; quem só consulta vê os dados, sem os botões.
- **Adicionar materiais**, dentro de um tipo, lista o que ele ainda não usa. Cada material entra com 1 unidade, e a quantidade se ajusta na ficha.
- **Retirar só de** um tipo zera a quantidade dele: o material sai da lista desse tipo e do app de campo, e os outros tipos continuam com ele. Se nenhum outro tipo usa o material, o caminho é desativar.
- **Desativar em todos os tipos** tira o material das listas e das próximas blitz, mas ele continua no histórico e nas pendências. Fica em **Desativados**, de onde dá para conferir as quantidades e **Reativar**.
- Depois de salvar, adicionar, retirar, desativar ou reativar aparece **Desfazer** por 15 segundos.
- Os **tipos de equipe** são fixos. O que se edita por item é grupo, descrição, tempo útil, preço e a quantidade exigida em cada tipo.
- O app de campo recebe a lista por `/api/campo/materiais` (só itens ativos, sem preço) e a atualiza sozinho. Cada blitz leva a versão da lista que o celular viu: itens criados depois dela não são exigidos dessa blitz, e itens removidos depois dela ainda são aceitos. Assim uma blitz feita sem sinal não fica presa na fila por causa de uma edição.
- Alterar a quantidade de um item não muda blitz já registradas: elas guardam a quantidade exigida na época. Alterar a descrição aparece também no histórico.
- Enquanto a migração não rodou, tudo funciona com o arquivo e a aba Materiais avisa que a edição ainda não está ativa.

## Escopo da blitz: EPI individual ou EPC da equipe

O app de campo abre numa tela que pergunta **o que verificar**: **EPI** ou **EPC**. Só o escolhido é exigido e enviado; o outro é outra blitz. (O escopo "Tudo" não é mais criado pelo app, mas as blitz antigas continuam valendo.)

- **EPI, individual**: a pessoa informa a equipe e **um colaborador**, e marca os EPIs dele. Cada colaborador é uma blitz; depois de registrar, a equipe continua preenchida para o próximo. O EPC não é aceito.
- **EPC**: a equipe e o nome dos membros, com o EPC da equipe. O EPI por colaborador não é aceito.
- **Busca de equipe**: o campo do prefixo ignora espaço, hífen, o "MA-" do começo e o "M" do fim, então "BCB F009", "bcbf009" e "MA-BCB-F009M" acham a mesma equipe.
- **Quantidade**: ao marcar **Troca** ou **Faltante** num item com mais de uma unidade exigida, um modal pergunta quantas (de 1 até o exigido; no EPI, por colaborador). Item de 1 unidade não pergunta. No EPI a quantidade fica em `blitz_epi_pessoas.quantidade` e entra no valor da pendência (preço × quantidade); a aba Blitzes mostra `×N`.
- O painel mostra a marca **Só EPI** ou **Só EPC** no histórico de Blitzes e no ranking do Dashboard. No Dashboard, a situação de uma equipe vale para todas as blitz do último dia dela (várias blitz de EPI no mesmo dia contam juntas).
- **GOMAN, EPC**: em vez da lista de colaboradores, o app pede o **nome do encarregado**, com as mesmas sugestões e o mesmo pedido de cadastro. O nome é gravado como o único nome da blitz (`colaboradores`) e o histórico de Blitzes o mostra como **Encarregado**.
- Precisa das migrações `20261108120000_blitz_escopo.sql` (coluna `blitzes.escopo` e parâmetro `p_escopo` em `registrar_blitz`) e `20261222100000_epi_quantidade.sql` (coluna `blitz_epi_pessoas.quantidade`). Sem a segunda, tudo funciona com 1 unidade por pendência de EPI, e uma Troca ou Faltante de EPI com mais de 1 unidade é recusada com a instrução de rodar a migração.

## Aba Blitzes: período, dia e ordem

A aba **Blitzes** é o registro das inspeções:

- **Lista por dia** à esquerda e a **blitz aberta** à direita: fotos (clique para ampliar e passar de uma para outra), quem participou, quantos itens foram verificados e o que foi encontrado, por equipe (EPC) e por colaborador (EPI). No celular aparece uma coisa de cada vez.
- Cada item mostra como está **agora** no Controle: em aberto, resolvido (quando e por quem) ou **visto de novo**, quando o mesmo item, ainda em aberto, apareceu numa blitz mais nova da equipe e conta nela. A soma dos itens em aberto de todas as blitz é o total do Controle. **Resolver no Controle** leva à equipe.
- **PDF desta blitz**: os dados da inspeção, o que foi **resolvido** (quando, por quem e quantos dias depois), o que segue em aberto, as fotos e, no fim, a **lista completa dos materiais** verificados, com a situação na inspeção e a de agora (`GET /api/blitz/:id/itens`).
- **Relatório em PDF**: as blitzes que estão na lista, com os filtros usados. Traz os totais, o tempo médio para resolver e, por equipe, cada item resolvido e em aberto. Um item visto em duas blitzes e resolvido uma vez conta uma vez só. Os dois são feitos no navegador (`src/lib/pdfResolucoes.ts`), sobre a mesma folha do PDF do campo (`src/lib/pdfBase.ts`).
- A **faixa** no topo mostra quantas blitz houve em cada dia do mês; clicar num dia mostra só ele. Com **Todas as datas** (`GET /api/blitz?mes=todos`), ela mostra os meses, e clicar abre os dias dele.
- Filtros: Com pendência ou Em dia, busca por equipe, pessoa ou material, processo, EPI ou EPC e inspetor. Período, dia, filtros, ordem e a blitz aberta voltam como o usuário deixou ao recarregar a página.

## PDFs do Controle

Seguem os filtros da tela e separam **Faltantes**, **Trocar** e **Resolvidos** (`src/lib/pdfControle.ts`):

- **Relatório em PDF**: tudo o que está na lista, com quantidade, valor e há quantos dias está em aberto. Organizado por equipe ou por material, conforme a lista: por material, serve de lista de separação ou de compra, com o total de unidades de cada um.
- **PDF desta equipe** / **PDF deste material**: só o que está aberto à direita, com as fotos das trocas e as observações.

## PDF do Dashboard

**Relatório em PDF** (`src/lib/pdfDashboard.ts`): na primeira página, os números do período (equipes inspecionadas por processo, resolvidos, em aberto e os materiais que mais faltam); depois, a situação de cada equipe: com pendência, em dia e sem blitz. Os filtros da lista de equipes valem para essa segunda parte.

## Inspetor e fotos de evidência

Toda blitz nova exige o **nome de quem inspeciona** (texto livre, 3 a 80 caracteres) e de **1 a 3 fotos** tiradas no fim da inspeção, como evidência.

- O nome fica guardado no celular (`localStorage`) e já vem preenchido na próxima blitz. As fotos não: cada blitz tira as suas.
- No EPI individual o inspetor é informado à parte do colaborador, porque outra pessoa pode inspecioná-lo. O campo fica no bloco "Evidência da inspeção", no EPI e no EPC.
- **N/A** (não se aplica): além de OK, Troca e Faltante. Conta como resposta, mas o item não é verificado, não vira pendência e não pede foto nem quantidade. Fica em `blitzes.nao_se_aplica` e aparece no fim da blitz, na aba Blitzes. Ao menos um item precisa de outra resposta. A opção só aparece no app depois da migração `supabase/migrations/20261223140000_blitz_nao_se_aplica.sql`.
- **Celular com pouca memória**: abrir o aplicativo da câmera pode fazer o Android fechar o navegador ("Devido à insuficiência de memória, não foi possível concluir a operação anterior"). Por isso a foto é tirada **dentro do PAES** (`src/campo/Camera.svelte`), sem sair da página. A câmera do celular fica como alternativa, se a de dentro não abrir ou estiver sem permissão.
- **Rascunho** (`src/campo/rascunho.ts`): cada resposta, nome e foto fica guardado no celular na hora. Se a página fechar, ela volta de onde parou, inclusive no meio do envio, sem duplicar a blitz. O rascunho some ao registrar e vale por 24 horas.
- **Foto da troca**: ao marcar **Troca** num item (EPI ou EPC), o app exige a **foto do item que será trocado**, uma por item. Sem ela o botão de registrar fica bloqueado ("Falta: N fotos de troca"). Marcar OK ou Faltante apaga a foto. As fotos sobem junto com a evidência (mesmo bucket, mesma fila sem sinal) e o caminho fica em `blitz_itens.foto` (EPC) e `blitz_epi_pessoas.foto` (EPI). A aba Blitzes e o **Controle** mostram a miniatura (clique para abrir em tamanho real): ao lado do material ou do colaborador, e abaixo do material na linha da pendência. O servidor só exige a foto de apps novos (campo `fotosDeTroca`), para não recusar blitz antigas guardadas no celular. Precisa da migração `supabase/migrations/20261222120000_foto_troca.sql`; sem ela, uma blitz com foto de troca é recusada com a instrução de rodar a migração.
- A foto é reduzida no celular (lado maior de 1600 px, JPEG de até 3 MB) e enviada para o bucket privado `evidencias` do Supabase Storage, em `campo/<uuid>.jpg`. O painel mostra as miniaturas no detalhe da blitz, em Blitzes, por links assinados que valem 1 hora.
- Funciona sem conexão: a blitz e as fotos ficam juntas na fila do celular (IndexedDB) e sobem na ordem certa, fotos primeiro, quando a conexão volta. A lista de pendentes mostra "Inspetor X · N fotos".
- Blitz anteriores à exigência aparecem no histórico como "sem fotos".
- Precisa da migração `supabase/migrations/20261111100000_inspetor_fotos.sql` (colunas `blitzes.inspetor` e `blitzes.fotos` e o bucket `evidencias`). Enquanto ela não roda, a blitz nova é recusada com a instrução de rodar a migração, e o app de campo a mantém na fila.

## Estoque (só o proprietário)

A seta ao lado das abas troca o painel para a área de **Estoque**, que substitui a planilha "Relatório de estoque mínimo". Ela tem duas abas:

- **Estoque**: cada material com o que há, o mínimo, quanto tempo dura e quanto comprar. As quatro situações no topo (sem estoque, abaixo do mínimo, no mínimo ou acima, não comprar) filtram a lista; o que está sem estoque e não é comprado aparece nas duas. Com uma base escolhida, saldo, consumo e mínimo passam a ser só dela (o mínimo, na proporção do que ela consome), e a lista mostra quanto há nas outras bases para transferir. A ficha mostra o saldo e o consumo por base, o consumo mês a mês, e edita mínimo, preço, reserva para equipes novas, código TOTVS e se o material entra na compra.
- **Compras**: o que falta para chegar ao mínimo, por tipo, com o código TOTVS. Sai em Excel (`src/lib/listaDeCompras.ts`) e em PDF (`src/lib/pdfCompras.ts`); com uma busca, só com o que está na tela.

As contas ficam em `src/lib/estoque.ts`: comprar = mínimo - (saldo - reservado) - a caminho. O mínimo de cada material é um valor gravado e só muda quando alguém edita ou confirma **Recalcular mínimos** (média mensal, mais a folga, vezes os meses de cobertura), que mostra o efeito na compra antes de gravar e pode ser desfeito.

**Atualizar dados** lê os dois relatórios do GPM no navegador (`src/lib/planilhaEstoque.ts`, num worker) e reconhece cada um pelas colunas:

- **Saldo**: `BASE`, `CODIGO`, `TIPO`, `MATERIAL`, `QTD DISPONIVEL` e `ULTIMA SAIDA`. Cada importação fica guardada; vale a mais recente.
- **Baixas**: `estoque_origem`, `data_baixa`, `cod_mater` e `Qtd`. São somadas por mês, material e base de onde saíram. Reimportar um mês troca o mês inteiro, e um mês cujas baixas não chegam ao fim dele fica fora da média.

**Pedidos**: em Compras, **Marcar como pedido** tira os materiais da compra e os leva para **A caminho**, com a data e o número do pedido. Ali se marca o que chegou, no todo ou em parte, ou se cancela o resto; dá para desfazer. O recebido só entra no estoque com o saldo novo do GPM. Se o saldo sobe depois do pedido, a linha avisa que o material pode ter chegado. Fica na tabela `estoque_pedidos`, migração `supabase/migrations/20261230140000_estoque_pedidos.sql`; sem ela, Compras funciona sem essa parte.

Precisa da migração `supabase/migrations/20261230100000_estoque.sql`. Enquanto ela não roda, a área só mostra o aviso.

## Dashboard

O período fica no topo da página (`SeletorPeriodo.svelte`, o mesmo da aba Blitzes): um mês, com setas, ou **Todas as datas**, que na API é `?mes=todos`. Com todas as datas, os blocos "do mês" valem desde a primeira blitz, não há comparação com o mês anterior e "Sem blitz" são as equipes nunca inspecionadas.

A página responde a quatro perguntas, nesta ordem, e cada bloco diz se fala **do mês** ou **de agora**:

- **Inspeções do mês**: quantas equipes do cadastro já foram inspecionadas, a comparação com o mês anterior e a cobertura de cada processo. "Ver as N que faltam" abre a lista das equipes daquele processo sem blitz no mês.
- **Pendências agora**: o que está em aberto no Controle, de todos os meses, e o que passou de 15 dias (`DIAS_PENDENCIA_ANTIGA`), com atalhos para o Controle. Abaixo, quantas das pendências encontradas no mês já foram resolvidas.
- **Equipes do mês**: toda equipe está em **Com pendência**, **Em dia** ou **Sem blitz**, então as três somam o cadastro. "Com pendência" e "Em dia" valem pelo que o Controle diz agora, e não só pela última blitz. Sem blitz mostra primeiro as nunca inspecionadas e depois as mais antigas. Há busca e filtros de processo e base; a equipe com algo em aberto leva direto a ela no Controle.
- **O que mais falta agora**: os materiais com mais itens em aberto, de todos os meses. Cada um abre no Controle a lista de quem precisa dele.

No computador as duas listas ficam lado a lado com a mesma altura e rolam por dentro. Em telas estreitas elas se empilham, e um botão mostra o resto de cada uma.

## Materiais de prioridade

Materiais de altíssima importância para a segurança (luva classe 0, bota dielétrica e outros) podem ser marcados como **Prioridade de segurança** na ficha deles, na aba Materiais. Enquanto houver Troca ou Faltante em aberto de um deles, a pendência fica em alerta: um "!" e o fundo vermelho claro piscando.

- **Menu**: o "!" pisca na aba Controle, à vista de qualquer página.
- **Dashboard e Controle**: uma faixa no topo diz quantas são, em quantas equipes e de quais materiais. Equipes e materiais com prioridade em aberto vêm antes dos outros, em qualquer ordem escolhida.
- **Na equipe** (Controle e Blitzes): elas ficam num bloco próprio, antes de todos. O Controle também tem o filtro **Prioridade**, e a planilha exportada, a coluna Prioridade.
- Quem pede "menos movimento" no sistema vê o alerta parado, com a mesma cor.
- Precisa da migração `supabase/migrations/20261223100000_material_prioridade.sql`. Ela já marca os itens da planilha "ITENS CRITICOS DE TROCA". Enquanto não roda, eles já aparecem em alerta, mas não dá para marcar nem desmarcar.

## Controle de pendências

A aba **Controle** lista cada Troca ou Faltante registrado numa blitz, até alguém marcar como resolvido (item trocado ou entregue).

- A página é uma **lista à esquerda** e, à direita, os **itens** do que foi escolhido nela. A lista pode ser **por equipe** (o que falta nesta equipe) ou **por material** (quem precisa deste material, com o total de unidades), e pode ser ordenada por mais itens, mais antigas, maior valor ou nome. No celular aparece uma coisa de cada vez.
- **Resolver** fica em cada item. Marcando as caixas (ou a do título do bloco, que marca todos), dá para resolver vários de uma vez. Depois de resolver ou reabrir aparece **Desfazer** por 15 segundos. Só os itens alterados são atualizados; a lista não é recarregada.
- Filtros: em aberto, resolvidas ou todas; busca por equipe, pessoa ou material (palavras em qualquer ordem); Faltante, Troca, há mais de 15 dias, EPI ou EPC e processo. Cada opção mostra quantos itens traria. O texto do topo diz quantos itens, em quantas equipes e o valor (preço do catálogo × quantidade), sempre com os filtros atuais.
- Quando os filtros escondem itens em aberto da equipe escolhida, a página avisa quantos são.
- Na equipe, os itens ficam em blocos: os da equipe (EPC) e os de cada colaborador (EPI). Cada item mostra a data da blitz, quem inspecionou, a observação, a foto da troca, o valor e há quantos dias está em aberto (em destaque depois de 15).
- **Fotos das inspeções** (recolhida) mostra a evidência de cada blitz da equipe. A lista de pendências devolve essas fotos em `evidencias`, por código de blitz, com links assinados de 1 hora.
- A **Multa** fica no topo, em `MultaControle.svelte`, com a explicação, o termômetro e a arte para o WhatsApp no "?". Ela não segue os filtros.
- **Importar baixas** reconhece a equipe pelo prefixo atual ou pelo **antigo**, que o GPM continua usando ("SMT002/LIGAÇÃO NOVA", ou só "SMT002", é a `MA-SMT-M001M`). A ligação é o campo Equipe GPM do cadastro de equipes. Se nenhuma coluna tiver nome conhecido para a equipe, vale a que mais tem prefixos. Quando duas equipes têm o mesmo prefixo antigo, item da equipe não é resolvido: a prévia mostra a linha com o motivo.
- Botão **Exportar planilha** gera um `.xlsx` com o filtro de situação escolhido, incluindo as colunas Inspetor e Valor (R$).
- O Dashboard mostra o total de pendências em aberto, de todos os meses.
- Precisa da migração `supabase/migrations/20261106100000_pendencias_resolvidas.sql`, rodada no SQL Editor depois das anteriores. Sem ela, a aba mostra um aviso e o Dashboard continua funcionando sem esse indicador.

## Fim da inspeção: envio, aviso no WhatsApp e PDF

Ao registrar, o app de campo abre uma **tela própria** (`src/campo/TelaEnvio.svelte`): primeiro o andamento do envio (cada foto e o registro) e depois o resultado, com a contagem de OK, Troca, Faltante e N/A e a lista do que precisa ser providenciado, com os itens de prioridade na frente.

- **Avisar no WhatsApp**: aparece quando há Troca ou Faltante. Abre a conversa com o **responsável** da equipe (sem ele, o supervisor) e a mensagem pronta: equipe, colaborador, itens, observações, o link da foto de cada Troca e das fotos da inspeção. Quem toca em enviar é o próprio inspetor. A mensagem é montada no servidor (`server/aviso.ts`) e volta na resposta de `POST /api/campo/blitz`.
- **Telefones**: ficam no banco (tabela `contatos`) e são editados no painel, em **Equipes > Contatos**. Nunca no código, que é público. Sem telefone, o WhatsApp abre a lista de conversas para o inspetor escolher. Precisa da migração `supabase/migrations/20261229100000_contatos.sql`; sem ela, o aviso funciona, só que sem o telefone.
- **Fotos na mensagem**: `GET /api/foto/<uuid>.jpg` abre a foto **sem login**, para quem recebe a mensagem. O endereço tem o identificador da foto, que não dá para adivinhar, mas quem tiver o link vê a foto. Com muitos itens, a mensagem leva só as fotos da inspeção.
- **Avisos por enviar**: um aviso que não foi aberto no WhatsApp fica numa lista na tela inicial do app por 7 dias. Numa inspeção feita sem conexão, ele aparece quando a fila consegue enviar.
- **Gerar PDF** (`src/campo/pdf.ts`, com jsPDF): checklist completo com o símbolo da CGB, as pendências separadas em **Faltantes** e **Trocar**, com foto, e as fotos da inspeção, no maior tamanho que couber na página. É feito no celular e funciona sem conexão. Depois de gerado, dá para compartilhar ou baixar.
- A tela volta com as fotos se o celular fechar o PAES ao abrir o WhatsApp (vale por 2 horas).

## Pendências de configuração

- Lista oficial de processos em `src/lib/compartilhado.ts` (`PROCESSOS`): hoje contém GSTC, GOMAN, GERE e ALMOXARIFADO.
- Cadastro de equipes na aba **Equipes**: as equipes sem blitz só aparecem no ranking de "não participaram" depois de cadastradas.

## Equipes e colaboradores

A aba **Equipes** tem três partes: o cadastro das equipes, o dos **Colaboradores** (os nomes sugeridos no app de campo, com os pedidos que esperam aprovação) e os **Contatos** (o WhatsApp de quem recebe os avisos de pendência).

- A lista pode ser organizada por prefixo, responsável, base ou tipo, com busca por prefixo, pessoa ou base e filtros de processo, base, tipo e grupo. Tocar numa equipe abre a **ficha** dela (`FichaEquipe.svelte`).
- **Sem tipo** aparece em destaque: é o tipo que diz o que a blitz cobra, e sem ele quem está em campo precisa escolher.
- **Equipe Campo** é o prefixo atual (LGV-E001M) e **Equipe GPM**, o prefixo antigo, com a função, que o GPM continua usando (LGV001/PLANTÃO). Os dois aparecem lado a lado na lista, na ficha e na planilha, e a busca acha por ele. Precisa da migração `supabase/migrations/20261223120000_equipes_prefixo_antigo.sql`, que já traz os da planilha de 10/12/2026.
- **Grupo**: ANCORA ou SPOT, mostrado como selo.
- **Sugestão de tipo** (`src/lib/sugestaoTipo.ts`): junta a função do prefixo antigo com a letra do prefixo (MA-BCB-**E**001M), comparada com as equipes já classificadas da mesma letra, processo e grupo. Se as duas discordam, não há sugestão. Nada é gravado sem confirmação.
- **Várias de uma vez**: marcando equipes, dá para alterar tipo, processo, base, grupo, situação, supervisor, coordenador ou gerência em todas (`POST /api/equipes/lote`, que muda só o campo escolhido). Só entram as equipes que estão na tela.
- Depois de alterar ou remover aparece **Desfazer** por 15 segundos. Uma equipe que já teve blitz não pode ser removida: marque como inativa.

## Planilha de equipes

Na aba **Equipes**, o botão **Exportar planilha** baixa o cadastro completo em `.xlsx`. Editar essa planilha e
reimportá-la pelo botão **Importar planilha** cria as equipes com prefixo novo e atualiza as equipes com prefixo
já cadastrado. **A importação nunca remove equipes** — uma linha apagada da planilha não apaga a equipe no
sistema; para remover, use "Remover do cadastro" na ficha da equipe.

A planilha precisa manter as colunas exportadas (Equipe Campo, Equipe GPM, Nome, Responsável, Supervisor, Coordenador, Gerência,
Base, Processo, Tipo de equipe, Status). Os nomes de antes ("Prefixo", "Prefixo novo", "Prefixos antigos") também são aceitos. **Tipo de equipe em branco mantém o do cadastro**, para uma planilha antiga não desfazer a classificação. O "Tipo de equipe" usa o nome do tipo (ex.: "A1 - MOTO"), não o código
interno; "Status" aceita "Ativa" ou "Inativa". Uma linha com prefixo em branco, tipo ou processo inválido, ou
repetida na planilha, é ignorada e relatada ao final da importação, sem interromper as demais linhas.

## Vídeos de fundo da tela de login

A tela de login usa dois vídeos em loop, `public/media/video-topo.*` (lado superior) e `public/media/video-base.*` (lado inferior), com capas `poster-topo.jpg` e `poster-base.jpg`. Eles vêm do modelo `login-cem` e são cortados na diagonal pelo próprio componente de login.

## 4. Publicar na Vercel

O frontend é publicado como arquivos estáticos (`dist/`) e a API roda como uma função no runtime Bun da Vercel (`api/[...path].ts`), usando o mesmo código do servidor local.

1. Suba o projeto para um repositório Git (GitHub, GitLab ou Bitbucket). O `.env` não vai para o repositório.
2. No painel da Vercel, **Add New > Project**, importe o repositório. A Vercel lê o `vercel.json` (instalação com `bun install`, build com `bun run build`, saída em `dist`).
3. Em **Settings > Environment Variables**, cadastre:
   - `SUPABASE_URL`: a URL do projeto Supabase.
   - `SUPABASE_SERVICE_ROLE_KEY`: a chave `service_role`. Marque como sensível e não use o prefixo `NEXT_PUBLIC_` nem `VITE_`, para que ela nunca chegue ao navegador.
4. Faça o deploy. Depois, confira em `https://<seu-projeto>.vercel.app/api/auth/me`: a resposta deve ser `{"erro":"Sessão não iniciada."}` com status 401.
5. Abra o endereço no celular, entre com seu login e instale o app na tela inicial (**Instalar app**, na tela de login ou no menu da sua conta, no canto do topo).

Pontos de atenção:
- O runtime Bun da Vercel está em beta. Se o primeiro deploy falhar com erro de runtime, confira se o projeto está com o Bun habilitado nas configurações de Functions.
- O limite de tentativas de login (5 por 15 minutos) fica na memória de cada instância da função. Em produção, com várias instâncias, ele é menos rígido do que no servidor local. Se isso importar, o próximo passo é guardar as tentativas no Supabase.
- O service worker só funciona em HTTPS, então ele só é ativado no endereço publicado (e em `localhost` quando o build de produção roda).
