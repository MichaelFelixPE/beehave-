// Supabase Edge Function: admin-criar-usuario
// Cria a conta (e-mail + senha) e o perfil em aplicador_usuarios.
// Só funciona quando quem chama é um administrador ativo.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const PAPEIS = ['aplicador', 'supervisor', 'coordenador', 'psicologo', 'admin'];

function resposta(corpo: Record<string, unknown>) {
  return new Response(JSON.stringify(corpo), { headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    // 1. Quem está chamando?
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '');
    const { data: quemChama } = await admin.auth.getUser(token);
    if (!quemChama?.user) return resposta({ ok: false, erro: 'Sessão inválida. Saia e entre de novo.' });

    // 2. É administrador ativo?
    const { data: perfil } = await admin
      .from('aplicador_usuarios').select('papel, ativo').eq('id', quemChama.user.id).maybeSingle();
    if (!perfil || perfil.papel !== 'admin' || !perfil.ativo) {
      return resposta({ ok: false, erro: 'Apenas administradores podem cadastrar usuários.' });
    }

    // 3. Valida os dados
    const { email, senha, nome, papel } = await req.json();
    const emailLimpo = String(email ?? '').trim().toLowerCase();
    const nomeLimpo = String(nome ?? '').trim();
    if (!emailLimpo.includes('@')) return resposta({ ok: false, erro: 'E-mail inválido.' });
    if (nomeLimpo.length < 2) return resposta({ ok: false, erro: 'Informe o nome.' });
    if (String(senha ?? '').length < 6) return resposta({ ok: false, erro: 'A senha precisa ter pelo menos 6 caracteres.' });
    if (!PAPEIS.includes(papel)) return resposta({ ok: false, erro: 'Papel inválido.' });

    // 4. Cria a conta já confirmada (não depende de e-mail de confirmação)
    const { data: criado, error } = await admin.auth.admin.createUser({
      email: emailLimpo, password: senha, email_confirm: true, user_metadata: { nome: nomeLimpo },
    });
    if (error || !criado?.user) {
      const jaExiste = /already|registered|exists/i.test(error?.message ?? '');
      return resposta({
        ok: false,
        erro: jaExiste
          ? 'Já existe uma conta com esse e-mail. Para dar acesso a ela, deixe a senha em branco e clique em Liberar acesso.'
          : 'Não foi possível criar a conta: ' + (error?.message ?? 'erro desconhecido'),
      });
    }

    // 5. Cria o perfil no app (se falhar, desfaz a conta para não ficar pela metade)
    const { error: erroPerfil } = await admin.from('aplicador_usuarios').upsert({
      id: criado.user.id, nome: nomeLimpo, email: emailLimpo, papel, ativo: true,
    });
    if (erroPerfil) {
      await admin.auth.admin.deleteUser(criado.user.id);
      return resposta({ ok: false, erro: 'Falha ao salvar o perfil: ' + erroPerfil.message });
    }

    return resposta({ ok: true });
  } catch (e) {
    return resposta({ ok: false, erro: 'Erro inesperado: ' + (e instanceof Error ? e.message : String(e)) });
  }
});
