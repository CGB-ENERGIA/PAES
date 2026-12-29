export type Grupo = "EPI" | "EPC";

export type StatusItem = "ok" | "nao_ok" | "faltante";

export interface TipoEquipe {
  id: string;
  nome: string;
}

export interface Item {
  id: number;
  grupo: Grupo;
  descricao: string;
  preco: number;
  tempoUtil: number;
  quantidades: Record<string, number>;
}

export interface Materiais {
  tipos: TipoEquipe[];
  itens: Item[];
}

// Item do catálogo no banco. Removido (ativo falso) sai das listas e das próximas blitz, mas fica no histórico.
export interface ItemCatalogo extends Item {
  ativo: boolean;
  // Altíssima importância para a segurança: uma pendência deste item aparece em alerta, no topo.
  prioridade: boolean;
}

export interface MateriaisCatalogo {
  tipos: TipoEquipe[];
  itens: ItemCatalogo[];
  // Última alteração do catálogo (ISO). O app de campo a devolve na blitz, para a validação saber que lista ele viu.
  versao: string;
  // Falso enquanto a migração do catálogo não rodou: a lista vem do arquivo e não pode ser editada.
  noBanco: boolean;
}

// O que o app de campo precisa de cada item: sem preço nem tempo útil, que são dados de gestão.
export type ItemCampo = Pick<Item, "id" | "grupo" | "descricao" | "quantidades"> & { prioridade?: boolean };

export interface MateriaisCampo {
  tipos: TipoEquipe[];
  itens: ItemCampo[];
  versao: string | null;
  // O servidor já aceita N/A. Sem isso o app não mostra a opção, para ninguém montar uma blitz que seria recusada.
  naoSeAplica?: boolean;
}

// Campos editáveis de um item. As quantidades trazem um número por tipo de equipe.
export interface DadosItem {
  grupo: Grupo;
  descricao: string;
  tempoUtil: number;
  preco: number;
  quantidades: Record<string, number>;
  // Só na atualização: true reativa o item e false o desativa, junto com os demais campos. Omitido, não muda.
  ativo?: boolean;
  // Omitido, não muda.
  prioridade?: boolean;
}

export type StatusEquipe = "ativo" | "inativo";

export interface Equipe {
  prefixo: string;
  nome: string | null;
  responsavel: string | null;
  supervisor: string | null;
  coordenador: string | null;
  gerencia: string | null;
  base: string | null;
  processo: string | null;
  // Grupo da equipe (ANCORA ou SPOT), mostrado como selo. Nulo = sem grupo.
  grupo: string | null;
  // Código usado antes do atual, com a função (LGV001/PLANTÃO). Nulo = não tem.
  prefixoAntigo: string | null;
  status: StatusEquipe;
  // Nulo nas equipes importadas da planilha, até o tipo ser definido.
  tipoId: string | null;
}

// Campos editáveis de uma equipe (o prefixo identifica a equipe e não muda).
export type DadosEquipe = Omit<Equipe, "prefixo">;

// Campos que dá para alterar em várias equipes de uma vez.
export type CampoEmLote = "tipoId" | "processo" | "base" | "grupo" | "status" | "supervisor" | "coordenador" | "gerencia";

// Colaborador do cadastro. Pendente = pedido do app de campo, ainda sem aprovação.
export interface Colaborador {
  id: number;
  nome: string;
  status: "aprovado" | "pendente";
  criado_em: string;
  aprovado_em: string | null;
}

export interface ResultadoImportacaoColaboradores {
  processados: number;
  importados: number;
  ignorados: number;
}

// Resultado da importação da planilha de equipes: nunca remove, só cria e atualiza.
export interface ResultadoImportacaoEquipes {
  processadas: number;
  criadas: number;
  atualizadas: number;
  ignoradas: number;
  erros: string[];
}

// Como o inspetor informa cada item: quantos foram encontrados e quantos estão com defeito.
export interface NovoItemBlitz {
  itemId: number;
  encontrada: number;
  naoConforme: number;
  observacao?: string;
  // Caminho da foto do item que será trocado (campo/<uuid>.jpg), enviada antes da blitz. Só vale com Troca.
  foto?: string;
}

// Item já gravado: a situação é derivada das quantidades.
export interface ItemBlitz {
  itemId: number;
  status: StatusItem;
  exigida: number;
  encontrada: number;
  naoConforme: number;
  observacao?: string;
}

// EPI de um colaborador: EPI é individual, então cada colaborador tem a própria situação.
// OK = tem e está bom; Troca = tem, mas danificado e precisa trocar; Faltante = não tem.
export type { EscopoBlitz } from "./compartilhado";
import type { EscopoBlitz } from "./compartilhado";

export type SituacaoEpi = "ok" | "troca" | "faltante";

export interface PessoaItem {
  colaborador: string;
  itemId: number;
  status: SituacaoEpi;
  // Unidades em Troca ou Faltante, de 1 até o exigido por pessoa. Sem o campo, vale 1 na pendência.
  quantidade?: number;
  // Caminho da foto do EPI que será trocado. Só vale com Troca.
  foto?: string;
}

export interface NovaBlitz {
  // Itens marcados como N/A, pelo código. Não vão em `itens` nem em `pessoas`: não são verificados nem viram pendência.
  naoSeAplica?: number[];
  // Gerado no celular: impede que a mesma blitz seja gravada duas vezes após uma reconexão.
  idCliente?: string;
  data: string;
  // Nulo quando a blitz é feita pelo app de campo para uma equipe sem processo no cadastro.
  processo: string | null;
  prefixo: string;
  tipoId: string;
  colaboradores: string[];
  itens: NovoItemBlitz[];
  // Detalhe de EPI por colaborador, quando a blitz vem do app de campo.
  pessoas?: PessoaItem[];
  // Versão do catálogo de materiais que o app de campo usou. Itens criados depois dela não são exigidos desta blitz.
  catalogoVersao?: string;
  // O que esta blitz verifica. Sem o campo, vale "todos".
  escopo?: EscopoBlitz;
  // O app que enviou pede a foto de cada Troca. Sem o campo (app antigo), a foto não é exigida.
  fotosDeTroca?: boolean;
  // Quem fez a inspeção, e os caminhos das fotos de evidência já enviadas (POST /api/campo/foto).
  // Sem os dois campos é uma blitz antiga, de antes da exigência.
  inspetor?: string;
  fotos?: string[];
}

// Tudo o que uma blitz verificou, inclusive o que estava OK. O que é de um colaborador vem com o nome dele.
export interface ItemVerificado {
  itemId: number;
  descricao: string;
  exigida: number;
  status: StatusItem;
  colaborador: string | null;
}

// Mensagem pronta para o responsável da equipe, quando a blitz tem Troca ou Faltante. O app de campo abre o WhatsApp com ela.
export interface AvisoBlitz {
  // Nulo: a equipe não tem responsável no cadastro.
  responsavel: string | null;
  // Só dígitos, com o 55. Nulo: o inspetor escolhe a conversa no WhatsApp.
  telefone: string | null;
  texto: string;
  // Quantos itens pendentes a mensagem leva.
  itens: number;
}

// Responsável por equipes, com o WhatsApp que recebe os avisos.
export interface Contato {
  nome: string;
  telefone: string | null;
  equipes: number;
}

export interface ListaContatos {
  // Falso enquanto a migração dos contatos não rodou.
  ativo: boolean;
  contatos: Contato[];
  // Equipes ativas sem responsável nem supervisor no cadastro.
  semResponsavel: number;
}

export interface FotoBlitz {
  caminho: string;
  // Link assinado, de curta duração, só na listagem do painel. Ausente se a foto não pôde ser assinada.
  url?: string;
}

// Como está agora no Controle algo encontrado numa blitz. Sem nenhum dos campos, continua em aberto.
export interface SituacaoAtual {
  resolvidaEm?: string;
  resolvidaPor?: string;
  // Ainda em aberto, mas encontrado de novo numa blitz mais nova da equipe, com esta data: é nela que a pendência conta.
  repetidaEm?: string;
}

// Colaborador com um EPI em Troca ou Faltante, no detalhe de uma blitz feita pelo app de campo.
export interface PessoaPendente extends SituacaoAtual {
  colaborador: string;
  status: "troca" | "faltante";
  quantidade?: number;
  // Foto da Troca; o link assinado só vem na listagem do painel.
  foto?: FotoBlitz;
}

export interface BlitzResumo {
  id: number;
  data: string;
  processo: string | null;
  prefixo: string;
  tipoId: string;
  colaboradores: string[];
  // Blitz só de EPI ou só de EPC não verificou o resto; o painel mostra isso.
  escopo: EscopoBlitz;
  // Nulo nas blitz de antes da exigência do inspetor e das fotos.
  inspetor: string | null;
  fotos: FotoBlitz[];
  // Itens verificados, sem contar os N/A.
  totalItens: number;
  naoSeAplica: { itemId: number; descricao: string; grupo: Grupo }[];
  naoConformes: number;
  conforme: boolean;
  itensNaoConformes: (ItemBlitz &
    SituacaoAtual & { descricao: string; grupo: Grupo; prioridade: boolean; pessoas?: PessoaPendente[]; foto?: FotoBlitz })[];
  // Situação de agora, por pessoa e item. Só na aba Blitzes, e ausente se o controle não está ativo no banco.
  pendencias?: { abertas: number; resolvidas: number; repetidas: number };
}

// Controle de pendências: cada Troca ou Faltante registrado numa blitz, até alguém marcar como resolvido.
// EPI vem por colaborador; EPC (e EPI de blitz feita pelo painel) vem por equipe.
export interface Pendencia {
  // "epi:<id>" (EPI de um colaborador) ou "item:<blitz>:<item>" (item da equipe).
  chave: string;
  blitzId: number;
  itemId: number;
  descricao: string;
  grupo: Grupo;
  // O material é de prioridade: em aberto, fica em alerta no topo.
  prioridade: boolean;
  status: "troca" | "faltante";
  quantidade: number;
  // Preço unitário do item no catálogo (R$). O valor da pendência é preco × quantidade; 0 se o item não tem preço.
  preco: number;
  colaborador: string | null;
  prefixo: string;
  processo: string | null;
  data: string;
  // Quem fez a inspeção da blitz; nulo nas blitz de antes da exigência do nome.
  inspetor: string | null;
  observacao: string | null;
  // Foto do item que será trocado (só em Troca feita com o app novo). O link assinado vem na listagem do Controle.
  foto?: FotoBlitz;
  resolvidaEm: string | null;
  resolvidaPor: string | null;
}

// Usuário do sistema como a página Usuários o vê. A senha nunca sai do servidor.
export interface UsuarioGerenciado {
  id: number;
  login: string;
  nome: string;
  // Administrador: altera tudo, menos a página Usuários. Sem este perfil, o usuário só consulta.
  admin: boolean;
  // Proprietário: administrador que também abre a página Usuários. Não muda por ela.
  proprietario: boolean;
  ativo: boolean;
  criadoEm: string;
}

export interface DadosNovoUsuario {
  nome: string;
  login: string;
  senha: string;
  admin: boolean;
}

export type FiltroPendencias = "abertas" | "resolvidas" | "todas";

// Importação da planilha de baixas: o que será (ou foi) resolvido e o que ficou de fora, com o motivo.
export interface BaixaResolvida {
  prefixo: string;
  colaborador: string | null;
  material: string;
  status: "faltante" | "troca";
  quantidade: number;
  entregue: number;
  dataBlitz: string;
  dataBaixa: string;
}

export interface BaixaIgnorada {
  linha: number;
  alvo: string;
  material: string;
  dia: string;
  motivo: string;
}

export interface ImportacaoBaixas {
  // false na prévia; true depois de gravar.
  aplicado: boolean;
  linhas: number;
  resolver: BaixaResolvida[];
  ignoradas: BaixaIgnorada[];
}

export interface ListaPendencias {
  pendencias: Pendencia[];
  abertas: number;
  resolvidas: number;
  // Fotos de evidência da inspeção (1 a 3) das blitz das pendências listadas, pelo código da blitz, já com link assinado.
  // Só entram blitz que têm fotos.
  evidencias: Record<number, FotoBlitz[]>;
}

export interface RankingEquipe {
  prefixo: string;
  tipoId: string | null;
  processo: string | null;
  base: string | null;
  blitzes: number;
  // Última blitz no mês consultado, e a última de todas até o fim dele (nula: nunca inspecionada).
  ultimaData: string | null;
  ultimaDeTodas: string | null;
  conforme: boolean | null;
  // O que a última blitz da equipe verificou; "todos" quando ela olhou EPI e EPC.
  ultimoEscopo: EscopoBlitz | null;
  // Pendências da equipe no Controle (de qualquer blitz): em aberto e resolvidas. Nulos se o controle não está ativo.
  pendenciasAbertas: number | null;
  pendenciasResolvidas: number | null;
  // Das que estão em aberto, quantas são de material de prioridade.
  prioritarias: number;
  // Dia (AAAA-MM-DD) da última resolução, quando a equipe não tem mais nada em aberto.
  regularizadaEm: string | null;
}

// Material com pendência em aberto no Controle, de qualquer mês.
export interface MaterialEmFalta {
  itemId: number;
  descricao: string;
  grupo: Grupo;
  prioridade: boolean;
  // Pendências, unidades que faltam entregar ou trocar e equipes que esperam o material.
  itens: number;
  unidades: number;
  equipes: number;
}

// O que abrir no Controle quando a pessoa chega por um atalho de outra aba.
export interface AlvoControle {
  vista: "equipe" | "material";
  // Prefixo da equipe ou código do material. Sem ele, abre a lista.
  chave?: string;
  // Só o que está em aberto há mais de DIAS_PENDENCIA_ANTIGA dias.
  antigas?: boolean;
  // Só os materiais de prioridade.
  prioridade?: boolean;
}

// Pendências de prioridade em aberto agora, para o alerta.
export interface AlertaPrioridade {
  itens: number;
  equipes: number;
  // Descrições, da que tem mais pendências para a que tem menos.
  materiais: string[];
}

export interface Dashboard {
  // Nulo: todas as datas.
  mes: string | null;
  // Data da blitz mais antiga; nulo se não há nenhuma.
  desde: string | null;
  totalBlitzes: number;
  equipesParticipantes: number;
  equipesTotais: number;
  // O mês anterior, para comparar. Nulo com todas as datas.
  anterior: { mes: string; blitzes: number; equipes: number } | null;
  // Trocas e Faltantes no Controle; nulo se o controle não está ativo no banco.
  pendencias: {
    // Em aberto agora, de qualquer mês.
    abertas: number;
    equipes: number;
    antigas: number;
    // Encontradas nas blitz do período e quantas delas já foram resolvidas.
    encontradas: number;
    resolvidas: number;
    prioridade: AlertaPrioridade;
  } | null;
  participantes: RankingEquipe[];
  naoParticipantes: RankingEquipe[];
  materiais: MaterialEmFalta[];
}
