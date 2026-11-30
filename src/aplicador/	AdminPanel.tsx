      </form>

      <div className={cardCls}>
        <h2 className="mb-2 text-lg font-bold text-gray-900">Atribuições atuais</h2>
        {lista.length === 0 && <p className="text-sm text-gray-500">Nenhuma atribuição.</p>}
        {lista.map((a) => (
          <div key={a.aplicador_id + '-' + a.crianca_id} className="flex items-center justify-between border-t border-gray-100 py-2 first:border-0">
            <span className="text-sm text-gray-800">{a.aplicador_usuarios?.nome} → {a.aplicador_criancas?.nome}</span>
            <button className="text-sm text-red-600 underline" onClick={() => remover(a)}>Remover</button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ===== AplicadorApp =====
const NOME_PAPEL: Record<Papel, string> = { admin: 'Administrador', aplicador: 'Aplicador', medico: 'Supervisor', psicologo: 'Psicólogo', coordenador: 'Coordenador' };

export default function AplicadorApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    if (!supabaseConfigurado) {
      setCarregando(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      if (!data.session) setCarregando(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_evento, s) => {
      setSession(s);
      if (!s) {
        setPerfil(null);
        setCarregando(false);
      }
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const uid = session?.user.id;

  useEffect(() => {
    if (!uid) return;
    let ativo = true;
    supabase
      .from('aplicador_usuarios')
      .select('*')
      .eq('id', uid)
      .maybeSingle()
      .then(({ data }) => {
        if (!ativo) return;
        setPerfil((data as Perfil | null) ?? null);
        setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [uid]);

  let conteudo;
  if (!supabaseConfigurado) {
    conteudo = (
      <div className={`${cardCls} mx-auto max-w-md text-sm text-gray-700`}>
        A área do aplicador ainda não está configurada (faltam as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).
      </div>
    );
  } else if (carregando) {
    conteudo = <p className="text-center text-gray-500">Carregando…</p>;
  } else if (!session) {
    conteudo = <AplicadorLogin />;
  } else if (!perfil || !perfil.ativo) {
    conteudo = (
      <div className={`${cardCls} mx-auto max-w-md text-center`}>
        <p className="mb-3 text-sm text-gray-700">
          Seu acesso ainda não foi liberado pela Beehave. Fale com o administrador.
        </p>
        <button className={btnSecCls} onClick={() => supabase.auth.signOut()}>Sair</button>
      </div>
    );
  } else {
    conteudo = (
      <>
        <header className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <LogoAbelha size={36} />
            <div>
              <p className="font-bold text-gray-900">Olá, {perfil.nome.split(' ')[0]}</p>
              <p className="text-xs text-gray-500">{NOME_PAPEL[perfil.papel]}</p>
            </div>
          </div>
          <button className={btnSecCls} onClick={() => supabase.auth.signOut()}>Sair</button>
        </header>
        {perfil.papel === 'aplicador' ? <CheckinPanel perfil={perfil} /> : <AdminPanel perfil={perfil} />}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-amber-50/40 px-4 pb-12 pt-28">
      <div className="mx-auto max-w-5xl">{conteudo}</div>
    </div>
  );
}