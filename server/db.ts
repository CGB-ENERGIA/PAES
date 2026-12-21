import { createClient } from "@supabase/supabase-js";

// Cliente do Supabase usado só no servidor. A chave service_role ignora o RLS,
// por isso nunca pode sair do backend.
const url = process.env.SUPABASE_URL;
const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !chave) {
  throw new Error("Defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no arquivo .env (veja .env.example).");
}

export const db = createClient(url, chave, {
  auth: { persistSession: false, autoRefreshToken: false },
});

// O Supabase devolve no máximo 1000 linhas por consulta, sem avisar. Toda leitura de uma lista que pode crescer passa
// por aqui: lê em páginas e junta. A consulta precisa ter ordem fixa (order) para as páginas não se repetirem nem
// pularem linhas. Devolve { data, error } como o próprio cliente, para o chamador tratar o erro do mesmo jeito.
const TAMANHO_PAGINA = 1000;

type RespostaPagina = { data: unknown[] | null; error: { code?: string; message?: string } | null };

export async function lerTodas<T>(
  pagina: (de: number, ate: number) => PromiseLike<RespostaPagina>,
): Promise<{ data: T[]; error: null } | { data: null; error: NonNullable<RespostaPagina["error"]> }> {
  const linhas: T[] = [];
  for (let de = 0; ; de += TAMANHO_PAGINA) {
    const { data, error } = await pagina(de, de + TAMANHO_PAGINA - 1);
    if (error) return { data: null, error };
    linhas.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < TAMANHO_PAGINA) return { data: linhas, error: null };
  }
}
