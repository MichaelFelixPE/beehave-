import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createClient } from '@supabase/supabase-js';
import type { Session } from '@supabase/supabase-js';

// ARQUIVO ÚNICO: contém toda a área do aplicador (login, check-in, painel do admin).
// Para trocar o logo, altere a linha CAMINHO_LOGO mais abaixo.

// ===== supabase.ts =====
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Se as variáveis não existirem, o site NÃO quebra: só a área do aplicador avisa.
const supabaseConfigurado = Boolean(url && key);

const supabase = createClient(
  url || 'https://placeholder.supabase.co',
  key || 'placeholder-key',
  { auth: { storageKey: 'behave-aplicador-auth' } }
);

type Papel = 'admin' | 'aplicador' | 'supervisor' | 'coordenador' | 'psicologo';

interface Perfil {
  id: string;
  nome: string;
  email: string | null;
  papel: Papel;
  ativo: boolean;
}

// ===== util.ts =====
// Visual no mesmo estilo da tela de login (branco, detalhes em amarelo e preto)
const inputCls =
  'w-full rounded-xl border border-gray-200 bg-gray-50/60 px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 transition focus:border-amber-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-amber-100 disabled:opacity-60';
const btnCls =
  'rounded-xl bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-black hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0';
const btnSecCls =
  'rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm font-medium text-gray-700 transition hover:border-amber-300 hover:bg-amber-50/60 disabled:cursor-not-allowed disabled:opacity-50';
const btnDangerCls =
  'rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-red-700 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-50';
const cardCls = 'rounded-3xl bg-white p-5 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.22)] ring-1 ring-black/5 sm:p-6';
const labelCls = 'mb-1.5 block text-sm font-medium text-gray-700';

interface Posicao {
  lat: number;
  lng: number;
  prec: number;
}

function obterPosicao(): Promise<Posicao> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Este aparelho não oferece localização.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, prec: p.coords.accuracy }),
      (e) =>
        reject(
          new Error(
            e.code === 1
              ? 'Permissão de localização negada. Ative a localização no navegador e tente de novo.'
              : 'Não foi possível obter a localização. Tente em um local aberto.'
          )
        ),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });
}

// Fica ouvindo o GPS por alguns segundos e vai entregando leituras cada vez mais precisas.
// A primeira leitura do celular costuma ser aproximada (rede/Wi-Fi); o GPS de verdade chega em seguida.
function obterPosicaoPrecisa(aoMelhorar: (p: Posicao) => void, metaMetros = 25, limiteMs = 15000): Promise<Posicao> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('Este aparelho não oferece localização.')); return; }
    let melhor: Posicao | null = null;
    const terminar = () => {
      navigator.geolocation.clearWatch(id);
      clearTimeout(t);
      if (melhor) resolve(melhor);
      else reject(new Error('Não foi possível obter a localização. Tente em um local aberto.'));
    };
    const id = navigator.geolocation.watchPosition(
      (g) => {
        const p = { lat: g.coords.latitude, lng: g.coords.longitude, prec: g.coords.accuracy };
        if (!melhor || p.prec < melhor.prec) { melhor = p; aoMelhorar(p); }
        if (p.prec <= metaMetros) terminar();
      },
      (e) => {
        if (e.code === 1) {
          navigator.geolocation.clearWatch(id); clearTimeout(t);
          reject(new Error('Permissão de localização negada. Ative a localização no navegador e tente de novo.'));
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: limiteMs },
    );
    const t = setTimeout(terminar, limiteMs);
  });
}

function fmtDataHora(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtDuracao(seg: number): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(Math.floor(seg / 3600))}:${p(Math.floor((seg % 3600) / 60))}:${p(seg % 60)}`;
}

function paraInputLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

// Compara textos sem acento e sem diferença de maiúsculas (ex.: "joao" acha "João")
function semAcento(t: string): string {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

// Explica o erro do banco em palavras simples
function explicarErro(acao: string, err: { message?: string; code?: string } | null | undefined): string {
  const m = (err?.message ?? '').toLowerCase();
  if (m.includes('failed to fetch') || m.includes('network') || m.includes('load failed')) {
    return `Não foi possível ${acao}: sem conexão com a internet. Confira a internet e toque em "Tentar de novo".`;
  }
  if (err?.code === '42501' || m.includes('permission') || m.includes('row-level security')) {
    return `Não foi possível ${acao}: sua conta não tem permissão para isso. Fale com o administrador.`;
  }
  if (m.includes('jwt') || m.includes('expired')) {
    return `Não foi possível ${acao}: sua sessão expirou. Saia e entre de novo.`;
  }
  // Erros comuns do banco, traduzidos
  const c = err?.code ?? '';
  if (c === '23505' || m.includes('duplicate key')) return `Não foi possível ${acao}: esse registro já existe (nome, e-mail ou data repetidos).`;
  if (c === '23503' || m.includes('foreign key')) return `Não foi possível ${acao}: há outros dados ligados a ele (atendimentos, locais ou equipes).`;
  if (c === '23514' || m.includes('check constraint')) return `Não foi possível ${acao}: algum valor está fora do permitido. Confira os campos.`;
  if (c === '23502' || m.includes('null value')) return `Não foi possível ${acao}: falta preencher um campo obrigatório.`;
  if (m.includes('already registered') || m.includes('already been registered') || m.includes('already exists') && m.includes('user')) return `Não foi possível ${acao}: esse e-mail já tem cadastro.`;
  if (m.includes('invalid') && m.includes('email')) return `Não foi possível ${acao}: o e-mail não é válido.`;
  if (m.includes('password') && (m.includes('at least') || m.includes('short') || m.includes('weak'))) return `Não foi possível ${acao}: a senha é muito curta ou fraca.`;
  if (m.includes('could not find the function') || m.includes('schema cache') || c === 'PGRST202') return `Não foi possível ${acao}: o banco ainda não foi atualizado para esta função. Rode os blocos do passo a passo.`;
  if (m.includes('timeout') || m.includes('timed out')) return `Não foi possível ${acao}: o servidor demorou para responder. Tente de novo.`;
  if (m.includes('non-2xx') || m.includes('edge function') || m.includes('functionshttperror')) return `Não foi possível ${acao}: o serviço não respondeu. Tente de novo em instantes.`;
  if (m.includes('not found') || m.includes('object not found')) return `Não foi possível ${acao}: o item não foi encontrado (pode já ter sido apagado).`;
  // Mensagem já escrita em português pelas nossas funções do banco: mostra como está
  const msg = err?.message ?? '';
  if (/[ãõçéêáíóúâ]|\bnão\b|atendimento|aprendente/i.test(msg)) return `Não foi possível ${acao}: ${msg}`;
  return `Não foi possível ${acao}. Tente de novo; se continuar, avise o suporte (código ${c || 'desconhecido'}).`;
}

// Caixa vermelha de erro, com botão para tentar de novo
function AvisoErro({ texto, onTentar }: { texto: string; onTentar?: () => void }) {
  if (!texto) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
      <span>{texto}</span>
      {onTentar && (
        <button type="button" onClick={onTentar}
          className="rounded-xl bg-white px-3 py-1.5 text-sm font-semibold text-red-700 ring-1 ring-red-200 transition hover:bg-red-100">
          Tentar de novo
        </button>
      )}
    </div>
  );
}

// ===== Janela de confirmação no visual da Beehave (substitui a janelinha padrão do navegador) =====
type PedidoConfirmacao = { texto: string; botao: string; responder: (ok: boolean) => void };
let abrirConfirmacao: ((p: PedidoConfirmacao) => void) | null = null;
function confirmar(texto: string, botao = 'Confirmar'): Promise<boolean> {
  return new Promise((responder) => {
    if (abrirConfirmacao) abrirConfirmacao({ texto, botao, responder });
    else responder(window.confirm(texto)); // segurança: se a janela ainda não estiver pronta
  });
}
function ConfirmacaoHost() {
  const [pedido, setPedido] = useState<PedidoConfirmacao | null>(null);
  useEffect(() => { abrirConfirmacao = setPedido; return () => { abrirConfirmacao = null; }; }, []);
  if (!pedido) return null;
  const fechar = (ok: boolean) => { pedido.responder(ok); setPedido(null); };
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="alertdialog" aria-modal="true" aria-labelledby="conf-texto">
      <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl" style={{ backgroundColor: AMARELO_MARCA }} aria-hidden="true">
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01" /><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
        </div>
        <p id="conf-texto" className="text-base font-semibold text-gray-900">{pedido.texto}</p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button type="button" className={`${btnSecCls} flex items-center justify-center text-center`} onClick={() => fechar(false)}>Cancelar</button>
          <button type="button" autoFocus className={`${btnDangerCls} flex items-center justify-center text-center`} onClick={() => fechar(true)}>{pedido.botao}</button>
        </div>
      </div>
    </div>
  );
}

function msgErro(e: unknown): string {
  return e instanceof Error ? e.message : 'Erro inesperado. Tente novamente.';
}

// ===== LogoAbelha.tsx =====
interface LogoAbelhaProps {
  size?: number;
  className?: string;
}

// Para trocar a imagem, altere só o caminho abaixo.
// O arquivo precisa estar na pasta "public" do projeto.
const CAMINHO_LOGO = 'https://i.imgur.com/KukZ26T.jpg';

function LogoAbelha({ size = 24, className = '' }: LogoAbelhaProps) {
  return (
    <img
      src={CAMINHO_LOGO}
      alt="Beehave"
      width={size}
      height={size}
      className={`object-contain ${className}`}
      onError={(e) => {
        e.currentTarget.style.display = 'none';
      }}
    />
  );
}

// ===== Camera.tsx =====
interface Props {
  titulo: string;
  onCapturar: (foto: Blob) => void;
  onCancelar: () => void;
}

function Camera({ titulo, onCapturar, onCancelar }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [erro, setErro] = useState('');
  const [pronto, setPronto] = useState(false);
  const [capturando, setCapturando] = useState(false); // evita registrar duas vezes com toque duplo

  useEffect(() => {
    let cancelado = false;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErro('Este navegador não permite abrir a câmera. Use o Chrome ou o Safari atualizado, com o site em HTTPS.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user' }, audio: false })
      .then((stream) => {
        if (cancelado) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setPronto(true);
      })
      .catch(() => setErro('Não foi possível abrir a câmera. Permita o acesso à câmera no navegador e tente de novo.'));
    return () => {
      cancelado = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  function capturar() {
    const v = videoRef.current;
    if (!v || !v.videoWidth || capturando) return;
    setCapturando(true);
    const escala = Math.min(1, 800 / v.videoWidth);
    const c = document.createElement('canvas');
    c.width = Math.round(v.videoWidth * escala);
    c.height = Math.round(v.videoHeight * escala);
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => {
      if (b) onCapturar(b);
      else setCapturando(false); // falhou ao gerar a foto: deixa tentar de novo
    }, 'image/jpeg', 0.7);
  }

  return (
    <div className={cardCls}>
      <h2 className="mb-3 text-lg font-bold text-gray-900">{titulo}</h2>
      {erro ? (
        <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</p>
      ) : (
        <video ref={videoRef} autoPlay playsInline muted className="mb-3 w-full rounded-xl bg-black" />
      )}
      <div className="flex gap-2">
        {!erro && (
          <button type="button" className={`${btnCls} flex-1`} disabled={!pronto || capturando} onClick={capturar}>
            Tirar foto e confirmar
          </button>
        )}
        <button type="button" className={btnSecCls} onClick={onCancelar}>Cancelar</button>
      </div>
      {/* Aviso sobre o uso da foto */}
      <p className="mt-3 text-center text-xs text-gray-500">
        Esta foto serve apenas para confirmar sua presença no atendimento e não será usada para nenhum outro fim.
      </p>
    </div>
  );
}

// ===== Termo de Uso e Política de Privacidade =====
// >>> PREENCHA AQUI os dados da empresa e os prazos. Ao mudar o texto do termo, aumente TERMO_VERSAO
// para que todos vejam e aceitem de novo.
const TERMO_VERSAO = '2';
const EMPRESA = {
  razaoSocial: 'Pandora Psicologia ACs Associados',
  cnpj: '55.945.950/0001-48',
  email: '[e-mail de contato]',
  prazoAtendimentos: '5 anos',
  prazoFotos: '6 meses',
  atualizadoEm: '31/12/2026',
};

// O aceite fica guardado só neste aparelho/navegador (não vai para o banco)
function chaveTermo(uid: string) { return `beehave-termo-v${TERMO_VERSAO}-${uid}`; }
function termoAceito(uid: string): boolean {
  try { return localStorage.getItem(chaveTermo(uid)) === 'sim'; } catch { return false; }
}
function marcarTermoAceito(uid: string) {
  try { localStorage.setItem(chaveTermo(uid), 'sim'); } catch { /* navegador sem armazenamento: pede de novo na próxima vez */ }
}

function SecaoTermo({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="font-bold text-gray-900">{titulo}</h3>
      <div className="space-y-2 text-sm leading-relaxed text-gray-700">{children}</div>
    </section>
  );
}

function TextoTermo() {
  return (
    <div className="space-y-5">
      <p className="text-xs text-gray-500">Última atualização: {EMPRESA.atualizadoEm}</p>
      <SecaoTermo titulo="1. Quem somos">
        <p>Este aplicativo é da <strong>Beehave – Soluções Comportamentais</strong> ({EMPRESA.razaoSocial}, CNPJ {EMPRESA.cnpj}). Ele é usado só pela equipe da Beehave (administradores, supervisores, coordenadores, aplicadores e psicólogos) para registrar e acompanhar os atendimentos. Contato sobre privacidade: <strong>{EMPRESA.email}</strong>.</p>
      </SecaoTermo>
      <SecaoTermo titulo="2. Termo de uso: regras para quem usa o app">
        <p>Este aplicativo é <strong>de uso exclusivo para o trabalho na Beehave</strong>. Ele só pode ser usado para registrar e acompanhar atendimentos da empresa, nunca para fins pessoais ou de outras empresas. Ao entrar no app, você concorda em:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Usar só a sua conta</strong> e não passar sua senha para ninguém.</li>
          <li><strong>Fazer a chegada e a saída no local real do atendimento</strong>, no momento em que ele começa e termina, sem usar aplicativos que alterem a localização.</li>
          <li><strong>Nunca fotografar a criança ou o aprendente.</strong> A selfie é só de você, para confirmar sua presença.</li>
          <li><strong>Escrever os resumos de forma profissional e respeitosa</strong>, só com o que for necessário para o acompanhamento.</li>
          <li><strong>Manter sigilo</strong> sobre tudo o que vir no app. Não copiar, imprimir, fotografar a tela nem repassar dados de aprendentes ou colegas.</li>
          <li><strong>Avisar o administrador</strong> se perder o celular ou desconfiar que alguém acessou sua conta.</li>
        </ul>
        <p>A Beehave pode desativar uma conta que descumpra essas regras ou quando a pessoa deixar a equipe.</p>
      </SecaoTermo>
      <SecaoTermo titulo="3. Quais dados o app guarda">
        <p><strong>Sobre você, profissional:</strong> nome, e-mail e função na equipe; selfie na chegada e na saída de cada atendimento; localização (GPS) <strong>somente no momento da chegada e da saída</strong>, sem acompanhar você em outros momentos; data, hora e duração dos atendimentos; os resumos que você escreve; e registros de ações no sistema, como alterações e exportações feitas pelo administrador.</p>
        <p><strong>Sobre os aprendentes:</strong> nome ou iniciais; locais de atendimento (tipo de lugar, endereço e localização no mapa); e resumos das sessões, que podem conter informações sobre saúde e comportamento. <strong>O app não guarda fotos de crianças ou aprendentes.</strong></p>
      </SecaoTermo>
      <SecaoTermo titulo="3.1 Sobre as fotos de chegada e saída (selfies)">
        <ul className="list-disc space-y-1 pl-5">
          <li>A selfie é tirada <strong>só do profissional</strong>, no momento da chegada e da saída.</li>
          <li>Ela serve <strong>apenas para confirmar que você estava presente no atendimento</strong>, e não é usada para nenhuma outra finalidade.</li>
          <li><strong>Nunca se fotografa a criança ou o aprendente.</strong> Se alguém aparecer na foto sem querer, avise o administrador para que ela seja apagada.</li>
          <li>As fotos ficam em área privada e só podem ser vistas pelo administrador, por links que expiram em poucos minutos.</li>
          <li>Elas são apagadas depois de {EMPRESA.prazoFotos}.</li>
        </ul>
      </SecaoTermo>
      <SecaoTermo titulo="4. Para que usamos esses dados">
        <ul className="list-disc space-y-1 pl-5">
          <li>Confirmar que o atendimento aconteceu, no local e no horário certos.</li>
          <li>Organizar as equipes e as agendas de cada caso.</li>
          <li>Permitir a supervisão clínica: o supervisor acompanha o coordenador e os aplicadores, e o coordenador acompanha os aplicadores.</li>
          <li>Prestar contas às famílias e cumprir obrigações legais e contratuais.</li>
        </ul>
        <p>Os dados não são usados para nenhuma outra finalidade, como publicidade.</p>
      </SecaoTermo>
      <SecaoTermo titulo="5. Quem pode ver">
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Aplicador:</strong> só os próprios atendimentos.</li>
          <li><strong>Coordenador:</strong> os próprios e os dos aplicadores das equipes dele.</li>
          <li><strong>Supervisor:</strong> os próprios e os do coordenador e dos aplicadores das equipes dele.</li>
          <li><strong>Administrador:</strong> todos, para gestão e revisão.</li>
        </ul>
      </SecaoTermo>
      <SecaoTermo titulo="6. Base legal e consentimento">
        <p>Os dados dos profissionais são tratados para cumprir o contrato de trabalho ou de prestação de serviço com a Beehave e para garantir a segurança do atendimento. Os dados dos aprendentes são tratados com o <strong>consentimento do responsável legal</strong>, dado no contrato de serviço com a Beehave, e sempre no melhor interesse da criança ou do adolescente.</p>
      </SecaoTermo>
      <SecaoTermo titulo="7. Onde os dados ficam e com quem são compartilhados">
        <p>Os dados ficam em servidores de um serviço de nuvem contratado pela Beehave, com acesso protegido por senha e regras de permissão. <strong>A Beehave não vende nem repassa esses dados.</strong> O compartilhamento só acontece com os prestadores de tecnologia necessários para o app funcionar, ou quando exigido por lei ou por ordem de autoridade.</p>
      </SecaoTermo>
      <SecaoTermo titulo="8. Por quanto tempo guardamos">
        <p>Atendimentos e resumos: {EMPRESA.prazoAtendimentos}. Selfies: {EMPRESA.prazoFotos}. Depois disso, os dados são apagados ou anonimizados, a não ser que a lei exija guardar por mais tempo.</p>
      </SecaoTermo>
      <SecaoTermo titulo="9. Seus direitos">
        <p>Pela Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você, ou o responsável pelo aprendente, pode pedir a qualquer momento a confirmação de que tratamos seus dados e o acesso a eles, a correção de dados errados, a eliminação de dados desnecessários e informações sobre com quem eles foram compartilhados. Para isso, escreva para <strong>{EMPRESA.email}</strong>. Você também pode reclamar à Autoridade Nacional de Proteção de Dados (ANPD).</p>
      </SecaoTermo>
      <SecaoTermo titulo="10. Mudanças neste termo">
        <p>Este termo pode ser atualizado. Quando isso acontecer, a nova versão aparece aqui, com a data atualizada, e será pedido um novo aceite.</p>
      </SecaoTermo>
    </div>
  );
}

// Janela com o termo. Com onAceitar: pede o aceite (primeiro acesso). Sem: só leitura.
function JanelaTermo({ onFechar, onAceitar }: { onFechar: () => void; onAceitar?: () => void }) {
  const [marcado, setMarcado] = useState(false);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="termo-titulo">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <div className="relative border-b border-gray-100 px-6 pb-4 pt-6">
          <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: AMARELO_MARCA }} />
          <h2 id="termo-titulo" className="text-lg font-bold text-gray-900">Termo de Uso e Política de Privacidade</h2>
          {onAceitar && <p className="mt-1 text-sm text-gray-500">Antes de continuar, leia e aceite o termo de uso do app da Beehave.</p>}
        </div>
        <div className="overflow-y-auto px-6 py-5"><TextoTermo /></div>
        <div className="space-y-3 border-t border-gray-100 px-6 py-4">
          {onAceitar ? (
            <>
              <label className="flex cursor-pointer items-start gap-3 text-sm text-gray-800">
                <input type="checkbox" className="mt-0.5 h-5 w-5 accent-gray-900" checked={marcado} onChange={(e) => setMarcado(e.target.checked)} />
                Li e aceito o Termo de Uso e a Política de Privacidade.
              </label>
              <div className="flex gap-2">
                <button type="button" className={`${btnCls} flex-1`} disabled={!marcado} onClick={onAceitar}>Continuar</button>
                <button type="button" className={btnSecCls} onClick={onFechar}>Não aceito (sair)</button>
              </div>
            </>
          ) : (
            <button type="button" className={`${btnSecCls} w-full`} onClick={onFechar}>Fechar</button>
          )}
        </div>
      </div>
    </div>
  );
}

// ===== AplicadorLogin.tsx =====
// Imagens da marca: coloque os dois arquivos na pasta "public" do projeto.
const ICONE_ABELHA = '/beehave-icone.png'; // círculo com a abelha
const NOME_MARCA = '/beehave-nome.png'; // "beehave – Soluções Comportamentais"
const AMARELO_MARCA = '#FEE42D';

// Animações suaves da tela de login (desligadas para quem prefere menos movimento)
const ANIMACOES_LOGIN = `
@keyframes bh-voo { 0%,100% { transform: translateY(0) rotate(-2deg); } 50% { transform: translateY(-10px) rotate(2deg); } }
@keyframes bh-sombra { 0%,100% { transform: scaleX(1); opacity: .25; } 50% { transform: scaleX(.8); opacity: .15; } }
@keyframes bh-entrar { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: none; } }
@keyframes bh-polen { 0% { transform: translateY(0); opacity: 0; } 20% { opacity: .9; } 100% { transform: translateY(-60px); opacity: 0; } }
.bh-voo { animation: bh-voo 4s ease-in-out infinite; }
.bh-sombra { animation: bh-sombra 4s ease-in-out infinite; }
.bh-entrar { animation: bh-entrar .6s ease-out both; }
.bh-polen { animation: bh-polen 5s ease-in infinite; }
@media (prefers-reduced-motion: reduce) { .bh-voo, .bh-sombra, .bh-entrar, .bh-polen { animation: none; } }
`;

function AplicadorLogin() {
  const [verTermo, setVerTermo] = useState(false);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [verSenha, setVerSenha] = useState(false);
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErro('');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
    if (error) setErro('E-mail ou senha incorretos.');
    setBusy(false);
  }

  const campoCls =
    'w-full rounded-xl border border-gray-200 bg-gray-50/60 px-4 py-3 text-base text-gray-900 placeholder:text-gray-400 transition focus:border-amber-400 focus:bg-white focus:outline-none focus:ring-4 focus:ring-amber-100';

  return (
    <div className="relative mx-auto max-w-md">
      <style>{ANIMACOES_LOGIN}</style>

      {/* Pólen flutuando atrás do card */}
      <div className="pointer-events-none absolute -inset-x-16 top-16 hidden h-72 sm:block" aria-hidden="true">
        {[
          { l: '2%', t: '70%', s: 8, d: '0s' },
          { l: '6%', t: '30%', s: 5, d: '1.6s' },
          { l: '94%', t: '60%', s: 10, d: '.8s' },
          { l: '97%', t: '20%', s: 6, d: '2.4s' },
          { l: '91%', t: '90%', s: 5, d: '3.2s' },
        ].map((p, i) => (
          <span key={i} className="bh-polen absolute rounded-full"
            style={{ left: p.l, top: p.t, width: p.s, height: p.s, backgroundColor: AMARELO_MARCA, animationDelay: p.d }} />
        ))}
      </div>

      <div className="bh-entrar relative overflow-hidden rounded-3xl bg-white px-6 pb-8 pt-10 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.25)] ring-1 ring-black/5 sm:px-10">
        {/* Faixa fina com a cor da marca */}
        <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: AMARELO_MARCA }} />

        {/* Marca: abelha voando + nome */}
        <div className="flex flex-col items-center text-center">
          <div className="relative">
            <img src={ICONE_ABELHA} alt="" aria-hidden="true" className="bh-voo h-24 w-24 drop-shadow-sm" />
            <div className="bh-sombra mx-auto mt-1 h-1.5 w-12 rounded-full bg-black/20 blur-[2px]" />
          </div>
          <img src={NOME_MARCA} alt="Beehave – Soluções Comportamentais" className="mt-4 w-56 max-w-full" />
        </div>

        <div className="mt-8">
          <h1 className="text-lg font-bold text-gray-900">Área do aplicador</h1>
          <p className="mt-0.5 text-sm text-gray-500">Entre com o e-mail e a senha que a Beehave liberou para você.</p>
        </div>

        <form onSubmit={entrar} className="mt-5 space-y-4">
          <div>
            <label htmlFor="ap-email" className="mb-1.5 block text-sm font-medium text-gray-700">E-mail</label>
            <input id="ap-email" type="email" required autoComplete="username" placeholder="seuemail@exemplo.com"
              className={campoCls} value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label htmlFor="ap-senha" className="mb-1.5 block text-sm font-medium text-gray-700">Senha</label>
            <div className="relative">
              <input id="ap-senha" type={verSenha ? 'text' : 'password'} required autoComplete="current-password"
                placeholder="Sua senha" className={`${campoCls} pr-20`}
                value={senha} onChange={(e) => setSenha(e.target.value)} />
              <button type="button" onClick={() => setVerSenha(!verSenha)}
                className="absolute inset-y-0 right-3 my-auto h-fit rounded-md px-2 py-1 text-xs font-semibold text-gray-500 hover:bg-gray-100 hover:text-gray-900"
                aria-label={verSenha ? 'Esconder senha' : 'Mostrar senha'}>
                {verSenha ? 'Esconder' : 'Mostrar'}
              </button>
            </div>
          </div>

          {erro && (
            <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{erro}</p>
          )}

          <button type="submit" disabled={busy}
            className="group relative w-full overflow-hidden rounded-xl bg-gray-900 px-4 py-3.5 text-base font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md disabled:cursor-not-allowed disabled:opacity-60">
            <span className="relative z-10">{busy ? 'Entrando…' : 'Entrar'}</span>
            {/* Brilho amarelo que aparece ao passar o mouse */}
            <span className="absolute inset-x-0 bottom-0 h-1 transition-all duration-300 group-hover:h-full group-hover:opacity-15"
              style={{ backgroundColor: AMARELO_MARCA }} aria-hidden="true" />
          </button>

          <p className="text-center text-xs text-gray-500">
            Esqueceu a senha? Peça ao administrador da Beehave para redefinir.
            <br />
            <button type="button" onClick={() => setVerTermo(true)} className="mt-2 font-medium text-gray-600 underline underline-offset-2 hover:text-gray-900">
              Termo de Uso e Política de Privacidade
            </button>
          </p>
        </form>
      </div>

      {/* Link para voltar à página principal, fora do card */}
      <p className="mt-6 text-center">
        <a href="/" className="text-sm font-medium text-gray-500 underline-offset-4 transition-colors hover:text-gray-900 hover:underline">
          &larr; Voltar ao site
        </a>
      </p>

      {verTermo && <JanelaTermo onFechar={() => setVerTermo(false)} />}
    </div>
  );
}

// Busca o endereço (rua, número, bairro, cidade) a partir da posição do GPS, pelo OpenStreetMap (grátis, sem chave)
interface EnderecoGps { rua: string; numero: string; bairro: string; cidade: string }
async function enderecoPeloGps(lat: number, lng: number): Promise<EnderecoGps> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1&zoom=18&accept-language=pt-BR`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } },
    );
    if (!r.ok) throw new Error('falha');
    const j = (await r.json()) as { address?: Record<string, string> };
    const a = j.address ?? {};
    const uf = (a['ISO3166-2-lvl4'] ?? '').replace('BR-', '');
    const cidade = a.city || a.town || a.village || a.municipality || '';
    return {
      rua: a.road || a.pedestrian || a.residential || a.footway || a.path || '',
      numero: a.house_number || '',
      bairro: a.suburb || a.neighbourhood || a.quarter || a.city_district || '',
      cidade: cidade && uf ? `${cidade} – ${uf}` : cidade,
    };
  } finally {
    clearTimeout(t);
  }
}

// ===== Horário da Unimed e aviso de feriado =====
// Atendimento pelo Plano Unimed só pode COMEÇAR entre 06:00 e 20:00 (pelo relógio do celular, no fuso de onde o profissional está).
function horarioUnimedOk(d = new Date()): boolean {
  const min = d.getHours() * 60 + d.getMinutes();
  return min >= 6 * 60 && min <= 20 * 60;
}

// Feriados estaduais e municipais: base pública e gratuita do projeto "feriados-brasil" (GitHub, licença MIT),
// com todos os municípios. O app baixa a lista uma vez por ano e guarda no celular só os feriados da cidade.
const FERIADOS_FONTES = [
  'https://cdn.jsdelivr.net/gh/joaopbini/feriados-brasil@master/dados/feriados',
  'https://raw.githubusercontent.com/joaopbini/feriados-brasil/master/dados/feriados',
];

const dataISO = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// Feriados nacionais calculados no próprio app (inclui os que dependem da Páscoa)
function feriadosNacionais(ano: number): Record<string, string> {
  // Páscoa (algoritmo de Meeus/Jones/Butcher)
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  const pascoa = new Date(ano, mes - 1, dia);
  const mais = (n: number) => dataISO(new Date(ano, pascoa.getMonth(), pascoa.getDate() + n));
  return {
    [`${ano}-01-01`]: 'Confraternização Universal',
    [mais(-48)]: 'Carnaval',
    [mais(-47)]: 'Carnaval',
    [mais(-2)]: 'Sexta-feira Santa',
    [`${ano}-04-21`]: 'Tiradentes',
    [`${ano}-05-01`]: 'Dia do Trabalho',
    [mais(60)]: 'Corpus Christi',
    [`${ano}-09-07`]: 'Independência do Brasil',
    [`${ano}-10-12`]: 'Nossa Senhora Aparecida',
    [`${ano}-11-02`]: 'Finados',
    [`${ano}-11-15`]: 'Proclamação da República',
    [`${ano}-11-20`]: 'Dia da Consciência Negra',
    [`${ano}-12-25`]: 'Natal',
  };
}

// Cidade e estado de onde o profissional está (pelo GPS)
async function cidadePeloGps(lat: number, lng: number): Promise<{ cidade: string; uf: string } | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const r = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&addressdetails=1&zoom=10&accept-language=pt-BR`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } },
    );
    if (!r.ok) return null;
    const a = ((await r.json()) as { address?: Record<string, string> }).address ?? {};
    const uf = (a['ISO3166-2-lvl4'] ?? '').replace('BR-', '');
    const cidade = a.city || a.town || a.municipality || a.village || '';
    return cidade && uf ? { cidade, uf } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

type FeriadoBase = { data: string; nome: string; uf: string; codigo_ibge: number | null };

async function baixarJson<T>(caminho: string, limiteMs = 20000): Promise<T | null> {
  for (const base of FERIADOS_FONTES) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), limiteMs);
    try {
      const r = await fetch(`${base}/${caminho}`, { signal: ctrl.signal });
      if (r.ok) return (await r.json()) as T;
    } catch { /* tenta a próxima fonte */ } finally { clearTimeout(t); }
  }
  return null;
}

// Código IBGE da cidade (API oficial do IBGE, grátis e sem cadastro). Guardado no celular.
async function codigoIbge(cidade: string, uf: string): Promise<number | null> {
  const chave = `beehave_ibge_${uf}_${semAcento(cidade)}`;
  try { const v = localStorage.getItem(chave); if (v) return Number(v); } catch { /* sem cache */ }
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`, { signal: ctrl.signal });
    if (!r.ok) return null;
    const lista = (await r.json()) as { id: number; nome: string }[];
    const alvo = semAcento(cidade).replace(/[^a-z0-9]/g, '');
    const m = lista.find((x) => semAcento(x.nome).replace(/[^a-z0-9]/g, '') === alvo);
    if (!m) return null;
    try { localStorage.setItem(chave, String(m.id)); } catch { /* sem cache */ }
    return m.id;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

// Feriados estaduais e municipais da cidade, guardados por dia/mês ("MM-DD" -> nome).
// Se a base ainda não tiver o ano atual, usa a do ano anterior (as datas fixas se repetem todo ano).
async function feriadosDaCidade(cidade: string, uf: string, ano: number): Promise<Record<string, string>> {
  const ibge = await codigoIbge(cidade, uf);
  const chave = `beehave_feriados_${ibge ?? semAcento(cidade)}_${uf}_${ano}`;
  try { const salvo = localStorage.getItem(chave); if (salvo) return JSON.parse(salvo) as Record<string, string>; } catch { /* sem cache */ }
  for (const anoBase of [ano, ano - 1]) {
    const [estadual, municipal] = await Promise.all([
      baixarJson<FeriadoBase[]>(`estadual/json/${anoBase}.json`),
      ibge ? baixarJson<FeriadoBase[]>(`municipal/json/${anoBase}.json`) : Promise.resolve([] as FeriadoBase[]),
    ]);
    if (!estadual || !municipal) continue;
    const mapa: Record<string, string> = {};
    const incluir = (f: FeriadoBase) => {
      const m = String(f.data).match(/^(\d{2})\/(\d{2})\/\d{4}$/);
      if (m) mapa[`${m[2]}-${m[1]}`] = f.nome || 'Feriado';
    };
    estadual.filter((f) => f.uf === uf).forEach(incluir);
    if (ibge) municipal.filter((f) => Number(f.codigo_ibge) === ibge).forEach(incluir);
    try { localStorage.setItem(chave, JSON.stringify(mapa)); } catch { /* sem cache */ }
    return mapa;
  }
  return {};
}

// Onde o profissional está agora: posição do GPS e cidade/estado (no máximo ~14 s; nunca trava)
type LocalAtual = { lat: number; lng: number; cidade: string | null; uf: string | null };
async function localAtual(): Promise<LocalAtual | null> {
  try {
    const pos = await Promise.race([obterPosicao(), new Promise<null>((r) => setTimeout(() => r(null), 8000))]);
    if (!pos) return null;
    const lugar = await cidadePeloGps(pos.lat, pos.lng);
    return { lat: pos.lat, lng: pos.lng, cidade: lugar?.cidade ?? null, uf: lugar?.uf ?? null };
  } catch {
    return null;
  }
}

// Diz se HOJE é feriado no lugar onde o profissional está. Nunca trava: se algo falhar, devolve só o nacional.
async function feriadoHojeAqui(aqui: LocalAtual | null): Promise<string | null> {
  const hoje = new Date();
  const iso = dataISO(hoje);
  const nacional = feriadosNacionais(hoje.getFullYear())[iso];
  if (nacional) return nacional;
  if (!aqui?.uf) return null;
  // Feriados decretados de última hora, cadastrados pelo admin (estado inteiro ou só uma cidade)
  try {
    const { data } = await supabase.from('aplicador_feriados_extra').select('nome, cidade').eq('data', iso).eq('uf', aqui.uf);
    const norm = (t: string) => semAcento(t).replace(/[^a-z0-9]/g, '');
    const extra = ((data ?? []) as { nome: string; cidade: string | null }[])
      .find((f) => !f.cidade || (aqui.cidade && norm(f.cidade) === norm(aqui.cidade)));
    if (extra) return extra.nome;
  } catch { /* segue para a lista pública */ }
  if (!aqui.cidade) return null;
  try {
    const lista = await feriadosDaCidade(aqui.cidade, aqui.uf, hoje.getFullYear());
    return lista[iso.slice(5)] ?? null;
  } catch {
    return null;
  }
}

// Tipos de lugar para o check-in em local novo (um toque, sem digitar endereço)
const TIPOS_LOCAL = ['Casa', 'Escola', 'Clínica', 'Parque', 'Praça', 'Shopping', 'Outro'];

// ===== MapaEndereco (estilo iFood: alfinete fixo no meio, arrasta o mapa) =====
// Usa Leaflet + OpenStreetMap carregados da internet (grátis, sem chave, sem instalar nada).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type LeafletGlobal = any;
let leafletPromise: Promise<LeafletGlobal> | null = null;
function carregarLeaflet(): Promise<LeafletGlobal> {
  const w = window as unknown as { L?: LeafletGlobal };
  if (w.L) return Promise.resolve(w.L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    js.onload = () => resolve((window as unknown as { L: LeafletGlobal }).L);
    js.onerror = () => { leafletPromise = null; reject(new Error('mapa')); };
    document.head.appendChild(js);
  });
  return leafletPromise;
}

function distanciaM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function MapaEndereco({ inicio, onPonto }: { inicio: { lat: number; lng: number; prec?: number }; onPonto: (p: { lat: number; lng: number }) => void }) {
  const mapaRef = useRef<LeafletGlobal>(null);
  const pontoRef = useRef<LeafletGlobal>(null);   // ponto azul (onde a pessoa está)
  const raioRef = useRef<LeafletGlobal>(null);    // círculo da margem de erro
  const arrastouRef = useRef(false);              // depois que a pessoa mexe no mapa, ele não pula mais sozinho
  const aquiRef = useRef(inicio);
  const divRef = useRef<HTMLDivElement>(null);
  const [falhou, setFalhou] = useState(false);
  const [longe, setLonge] = useState(false);
  const [movendo, setMovendo] = useState(false);

  // Cria o mapa uma vez só
  useEffect(() => {
    let mapa: LeafletGlobal = null;
    let espera: ReturnType<typeof setTimeout> | undefined;
    let vivo = true;
    carregarLeaflet().then((L) => {
      if (!vivo || !divRef.current) return;
      const a = aquiRef.current ?? inicio;
      mapa = L.map(divRef.current, { zoomControl: false, attributionControl: true }).setView([a.lat, a.lng], 18);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mapa);
      mapaRef.current = mapa;
      setTimeout(() => { if (vivo) mapa.invalidateSize(); }, 250);
      raioRef.current = L.circle([a.lat, a.lng], { radius: Math.min(a.prec ?? 30, 500), color: '#2563eb', weight: 1, fillColor: '#3b82f6', fillOpacity: 0.12, interactive: false }).addTo(mapa);
      pontoRef.current = L.circleMarker([a.lat, a.lng], { radius: 7, color: '#ffffff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, interactive: false }).addTo(mapa);
      mapa.on('dragstart', () => { arrastouRef.current = true; });
      mapa.on('movestart', () => setMovendo(true));
      mapa.on('moveend', () => {
        setMovendo(false);
        const c = mapa.getCenter();
        const p = { lat: c.lat, lng: c.lng };
        setLonge(distanciaM(p, aquiRef.current ?? inicio) > 200);
        // espera o mapa parar um pouco antes de buscar o endereço (o serviço aceita 1 busca por segundo)
        if (espera) clearTimeout(espera);
        espera = setTimeout(() => onPonto(p), 700);
      });
    }).catch(() => { if (vivo) setFalhou(true); });
    return () => { vivo = false; if (espera) clearTimeout(espera); if (mapa) mapa.remove(); mapaRef.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Quando chega uma leitura de GPS mais precisa: move o ponto azul e, se a pessoa ainda não mexeu, centraliza nele
  useEffect(() => {
    aquiRef.current = inicio;
    const m = mapaRef.current;
    if (!m) return;
    pontoRef.current?.setLatLng([inicio.lat, inicio.lng]);
    raioRef.current?.setLatLng([inicio.lat, inicio.lng]);
    raioRef.current?.setRadius(Math.min(inicio.prec ?? 30, 500));
    if (!arrastouRef.current) m.setView([inicio.lat, inicio.lng], 18);
  }, [inicio.lat, inicio.lng, inicio.prec]);

  if (falhou) return <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Não foi possível abrir o mapa. Preencha o endereço abaixo.</p>;

  return (
    <div className="space-y-1">
      <div className="relative isolate h-52 overflow-hidden rounded-xl ring-1 ring-gray-200">
        <div ref={divRef} className="h-full w-full" />
        {/* Alfinete-abelha fixo no centro: quem se mexe é o mapa. Sobe um pouco enquanto arrasta. */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-[1000]" aria-hidden="true">
          {/* sombra no chão: diminui quando o alfinete sobe */}
          <div className="absolute left-0 top-0 h-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/40 blur-[2px] transition-all duration-200"
            style={{ width: movendo ? 9 : 16, opacity: movendo ? 0.25 : 0.5 }} />
          {/* pontinho redondo no chão, onde o alfinete vai cair */}
          <div className="absolute left-0 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-gray-900 shadow"
            style={{ opacity: movendo ? 1 : 0, transition: 'opacity 150ms' }} />
          {/* alfinete: sobe ao arrastar e cai com um quiquinho ao soltar */}
          <div className="absolute left-0 top-0"
            style={{
              transform: `translate(-50%, ${movendo ? -52 : -38}px)`,
              transition: movendo ? 'transform 150ms ease-out' : 'transform 350ms cubic-bezier(.34,1.8,.64,1)',
            }}>
            <svg width="32" height="39" viewBox="0 0 44 54" style={{ filter: 'drop-shadow(0 2px 2px rgba(0,0,0,.35))' }}>
              <defs>
                <radialGradient id="bh-corpo" cx="35%" cy="30%" r="75%">
                  <stop offset="0%" stopColor="#FFF59A" />
                  <stop offset="55%" stopColor={AMARELO_MARCA} />
                  <stop offset="100%" stopColor="#D9B600" />
                </radialGradient>
                <clipPath id="bh-gota"><path d="M22 52C22 52 40 33 40 20A18 18 0 1 0 4 20C4 33 22 52 22 52Z" /></clipPath>
              </defs>
              {/* asinhas */}
              <ellipse cx="9" cy="9" rx="8" ry="5.5" transform="rotate(-30 9 9)" fill="#FFFFFF" fillOpacity="0.9" stroke="#1A1A1A" strokeWidth="1.5" />
              <ellipse cx="35" cy="9" rx="8" ry="5.5" transform="rotate(30 35 9)" fill="#FFFFFF" fillOpacity="0.9" stroke="#1A1A1A" strokeWidth="1.5" />
              {/* corpo em gota com listras */}
              <path d="M22 52C22 52 40 33 40 20A18 18 0 1 0 4 20C4 33 22 52 22 52Z" fill="url(#bh-corpo)" />
              <g clipPath="url(#bh-gota)" fill="#1A1A1A">
                <rect x="0" y="16" width="44" height="5" />
                <rect x="0" y="27" width="44" height="5" />
                <rect x="0" y="38" width="44" height="5" />
              </g>
              <path d="M22 52C22 52 40 33 40 20A18 18 0 1 0 4 20C4 33 22 52 22 52Z" fill="none" stroke="#1A1A1A" strokeWidth="2.5" />
              {/* brilho */}
              <ellipse cx="15" cy="11" rx="4.5" ry="3" fill="#FFFFFF" fillOpacity="0.7" />
            </svg>
          </div>
        </div>
        {/* Botão para voltar o mapa para onde a pessoa está */}
        <button type="button" aria-label="Centralizar na minha localização"
          onClick={() => { arrastouRef.current = false; mapaRef.current?.setView([inicio.lat, inicio.lng], 18); }}
          className="absolute bottom-3 right-3 z-[1000] flex h-10 w-10 items-center justify-center rounded-full bg-white shadow-md ring-1 ring-black/10 hover:bg-gray-50">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.2" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="#2563eb" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></svg>
        </button>
      </div>
      <p className="text-xs text-gray-500">O ponto azul é onde você está. Arraste o mapa até o alfinete ficar em cima do lugar certo.</p>
      {longe && <p className="text-xs font-medium text-amber-800">O alfinete está a mais de 200 m de onde você está. Confira se é o lugar certo.</p>}
    </div>
  );
}

// ===== Ficha de frequência (PDF preenchido sobre os modelos oficiais da Beehave) =====
// >>> Os 3 modelos ficam na pasta public/fichas do projeto. Os códigos já vêm impressos neles.
const MODELOS_FICHA = {
  aplicador: { arquivo: '/fichas/frequencia-aplicacao.pdf', nome: 'Aplicação', codigo: '40042002' },
  coordenador: { arquivo: '/fichas/frequencia-coordenacao.pdf', nome: 'Coordenação', codigo: '40044055' },
  supervisor: { arquivo: '/fichas/frequencia-supervisao.pdf', nome: 'Supervisão', codigo: '40042001' },
} as const;
type PapelFicha = keyof typeof MODELOS_FICHA;
// Tipo do atendimento: pelo plano Unimed ou particular da Beehave (cada um tem a sua ficha)
type PlanoAtendimento = 'unimed' | 'beehave';
const NOME_PLANO: Record<PlanoAtendimento, string> = { unimed: 'Unimed', beehave: 'Outro' };
const ATIVIDADES_PADRAO = ['Reunião com família', 'Reunião com profissional', 'Reunião com escola'];

// Posições (em pontos do PDF, a partir do topo) medidas nos modelos
const LAYOUT_RETRATO = {
  altura: 841.9, atividade: false,
  colunas: [49.5, 113.0, 155.5, 191.0, 226.5, 361.5],
  linhas: [230.0, 243.0, 256.5, 269.5, 282.5, 296.0, 309.0, 322.0, 335.5, 348.5, 361.5, 374.5, 388.0, 401.0, 414.0, 427.5, 440.5, 453.5, 467.0, 480.0, 493.0, 506.0, 519.5, 532.5, 545.5, 559.0, 572.0, 585.0, 598.5, 611.5, 624.5, 638.0, 651.0, 664.0],
  total: { x: 186, y: 675.5 },
  campos: {
    aprendente: { x: 174, y: 63, max: 370 }, profissional: { x: 173, y: 104.5, max: 195 },
    senha: { x: 488, y: 104.5, max: 58 },
    casa: { x: 126, y: 125, max: 415 }, clinica: { x: 134, y: 145.8, max: 405 }, escola: { x: 133, y: 166.4, max: 405 },
  } as Record<string, { x: number; y: number; max: number }>,
};
const LAYOUT_PAISAGEM = {
  altura: 595.3, atividade: true,
  colunas: [71.0, 136.0, 191.0, 248.5, 304.5, 389.5, 581.0],
  linhas: [242.0, 261.0, 280.0, 299.0, 318.0, 337.5, 356.5, 375.5, 393.5, 411.5, 430.0],
  total: { x: 164, y: 441.5 },
  campos: {
    aprendente: { x: 201, y: 102.3, max: 395 }, profissional: { x: 196, y: 140.2, max: 600 },
    senha: { x: 720, y: 121.3, max: 76 },
    casa: { x: 149, y: 159.2, max: 320 }, escola: { x: 518, y: 159.2, max: 280 },
    clinica: { x: 157, y: 178.2, max: 310 }, outros: { x: 503, y: 178.2, max: 295 },
  } as Record<string, { x: number; y: number; max: number }>,
};

interface DadosFicha {
  crianca: string; profissional: string; papel: Papel;
  senha?: string | null; // senha de autorização da Unimed do período (só na ficha Unimed)
  locais: { descricao: string; endereco: string }[];
  atendimentos: { checkin_em: string; checkout_em: string | null; duracao_min: number | null; local_descricao: string | null; atividade: string | null }[];
}

// Tipo do local pelo nome: "Casa da avó" -> Casa, "Colégio X" -> Escola, "Praça – Centro" -> Praça
function tipoDoLocal(descricao: string | null): 'Casa' | 'Escola' | 'Clínica' | string {
  if (!descricao) return '';
  const d = semAcento(descricao);
  if (d.includes('casa')) return 'Casa';
  if (d.includes('escola') || d.includes('colegio')) return 'Escola';
  if (d.includes('clinica') || d.includes('consultorio')) return 'Clínica';
  return descricao.split(' – ')[0].trim();
}

// A ficha calcula SEMPRE pelos horários de chegada e saída (se o admin corrigir um horário, a ficha já sai certa).
// A duração gravada só é usada se faltar o horário de saída.
function minutosDoAtendimento(a: DadosFicha['atendimentos'][number]): number {
  if (a.checkout_em) return Math.max(0, Math.round((Date.parse(a.checkout_em) - Date.parse(a.checkin_em)) / 60000));
  return a.duracao_min != null ? Math.max(0, Math.round(Number(a.duracao_min))) : 0;
}
function horasTexto(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}
const FUSO_FICHA = 'America/Recife';
const dataFicha = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: FUSO_FICHA });
const horaFicha = (iso: string | null) => iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: FUSO_FICHA }) : '';

// Remove caracteres que a fonte padrão do PDF não consegue escrever (ex.: emoji)
function textoPdf(t: string): string {
  return (t ?? '').replace(/[^\u0020-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/g, '').trim();
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PdfLibGlobal = any;
let pdfLibPromise: Promise<PdfLibGlobal> | null = null;
function carregarPdfLib(): Promise<PdfLibGlobal> {
  const w = window as unknown as { PDFLib?: PdfLibGlobal };
  if (w.PDFLib) return Promise.resolve(w.PDFLib);
  if (pdfLibPromise) return pdfLibPromise;
  pdfLibPromise = new Promise((resolve, reject) => {
    const js = document.createElement('script');
    js.src = 'https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js';
    js.onload = () => resolve((window as unknown as { PDFLib: PdfLibGlobal }).PDFLib);
    js.onerror = () => { pdfLibPromise = null; reject(new Error('Não foi possível carregar o gerador de PDF. Confira a internet.')); };
    document.head.appendChild(js);
  });
  return pdfLibPromise;
}

async function gerarFichaPdf(dados: DadosFicha, papel: PapelFicha): Promise<Uint8Array> {
  const PDFLib = await carregarPdfLib();
  const modelo = MODELOS_FICHA[papel];
  // Procura o modelo em public/fichas e também direto em public
  const ehPdf = (b: Uint8Array) => String.fromCharCode(...b.slice(0, 5)) === '%PDF-';
  let bytesModelo: Uint8Array | null = null;
  for (const caminho of [modelo.arquivo, modelo.arquivo.replace('/fichas/', '/')]) {
    try {
      const resp = await fetch(caminho);
      if (!resp.ok) continue;
      const b = new Uint8Array(await resp.arrayBuffer());
      if (ehPdf(b)) { bytesModelo = b; break; }
    } catch { /* tenta o próximo */ }
  }
  if (!bytesModelo) {
    throw new Error(`O modelo da ficha não foi encontrado no site (${modelo.arquivo.replace('/fichas/', '')}). Confira se o arquivo está na pasta public com esse nome exato e publique o app de novo.`);
  }
  const tpl = await PDFLib.PDFDocument.load(bytesModelo);
  const saida = await PDFLib.PDFDocument.create();
  const fonte = await saida.embedFont(PDFLib.StandardFonts.Helvetica);
  const negrito = await saida.embedFont(PDFLib.StandardFonts.HelveticaBold);
  const L = papel === 'aplicador' ? LAYOUT_RETRATO : LAYOUT_PAISAGEM;

  // Escreve um texto cabendo na largura: diminui a letra até 6 e, se ainda não couber, corta com "…"
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function escrever(pg: any, bruto: string, x: number, yTopo: number, max: number, tam: number, centro = false, f = fonte) {
    let t = textoPdf(bruto);
    if (!t) return;
    let s = tam;
    while (s > 6 && f.widthOfTextAtSize(t, s) > max) s -= 0.5;
    while (t.length > 1 && f.widthOfTextAtSize(t, s) > max) t = t.slice(0, -2) + '…';
    const w = f.widthOfTextAtSize(t, s);
    pg.drawText(t, { x: centro ? x - w / 2 : x, y: L.altura - yTopo, size: s, font: f });
  }

  // Endereços do topo, agrupados pelo tipo do local; dois do mesmo tipo saem separados por "/"
  const grupos: Record<string, string[]> = { casa: [], escola: [], clinica: [], outros: [] };
  for (const l of dados.locais) {
    const tipo = tipoDoLocal(l.descricao);
    const end = (l.endereco ?? '').trim();
    if (!end) continue;
    if (tipo === 'Casa') grupos.casa.push(end);
    else if (tipo === 'Escola') grupos.escola.push(end);
    else if (tipo === 'Clínica') grupos.clinica.push(end);
    else grupos.outros.push(`${tipo}: ${end}`);
  }

  const porPagina = L.linhas.length - 1;
  const lista = dados.atendimentos;
  const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
  const totalMin = lista.reduce((t, a) => t + minutosDoAtendimento(a), 0);

  for (let pi = 0; pi < paginas; pi++) {
    const [pg] = await saida.copyPages(tpl, [0]);
    saida.addPage(pg);
    const c = L.campos;
    escrever(pg, dados.crianca, c.aprendente.x, c.aprendente.y, c.aprendente.max, 10);
    escrever(pg, dados.profissional, c.profissional.x, c.profissional.y, c.profissional.max, 10);
    escrever(pg, grupos.casa.join(' / '), c.casa.x, c.casa.y, c.casa.max, 10);
    escrever(pg, grupos.escola.join(' / '), c.escola.x, c.escola.y, c.escola.max, 10);
    escrever(pg, grupos.clinica.join(' / '), c.clinica.x, c.clinica.y, c.clinica.max, 10);
    if (c.outros) escrever(pg, grupos.outros.join(' / '), c.outros.x, c.outros.y, c.outros.max, 10);
    if (dados.senha) escrever(pg, dados.senha, c.senha.x, c.senha.y, c.senha.max, 10);

    lista.slice(pi * porPagina, (pi + 1) * porPagina).forEach((a, i) => {
      const yMeio = (L.linhas[i] + L.linhas[i + 1]) / 2 + 3;
      const col = L.colunas;
      const celula = (ci: number, txt: string) => {
        const max = col[ci + 1] - col[ci] - 6, meio = (col[ci] + col[ci + 1]) / 2;
        const t = textoPdf(txt);
        // Texto longo (ex.: atividade escrita em "Outros"): quebra em duas linhas em vez de ficar minúsculo
        if (t && fonte.widthOfTextAtSize(t, 7.5) > max) {
          const palavras = t.split(' '); let l1 = '';
          while (palavras.length && fonte.widthOfTextAtSize((l1 + ' ' + palavras[0]).trim(), 7) <= max) l1 = (l1 + ' ' + palavras.shift()).trim();
          escrever(pg, l1, meio, yMeio - 4, max, 7, true);
          escrever(pg, palavras.join(' '), meio, yMeio + 4, max, 7, true);
          return;
        }
        escrever(pg, txt, meio, yMeio, max, 9, true);
      };
      celula(0, dataFicha(a.checkin_em));
      celula(1, horaFicha(a.checkin_em));
      celula(2, horaFicha(a.checkout_em));
      celula(3, horasTexto(minutosDoAtendimento(a)));
      celula(4, tipoDoLocal(a.local_descricao)); // só o local de início
      if (L.atividade) celula(5, a.atividade ?? '');
    });

    if (pi === paginas - 1) escrever(pg, horasTexto(totalMin), L.total.x, L.total.y, 120, 9, false, negrito);
  }
  return saida.save();
}

// Períodos da ficha: Beehave = do dia 1 ao fim do mês; Unimed = do dia 26 ao dia 25 do mês seguinte.
// No caso da Unimed, ano/mes indicam o mês em que o período TERMINA (dia 25).
function periodosFicha(plano: PlanoAtendimento): { ano: number; mes: number; nome: string }[] {
  const hoje = new Date();
  const lista: { ano: number; mes: number; nome: string }[] = [];
  const dd = (n: number) => String(n).padStart(2, '0');
  // Unimed: a partir do dia 26 já vale o período que termina no mês seguinte
  const base = plano === 'unimed' && hoje.getDate() >= 26 ? 1 : 0;
  for (let i = 0; i < 6; i++) {
    const fim = new Date(hoje.getFullYear(), hoje.getMonth() + base - i, 1);
    if (plano === 'unimed') {
      const ini = new Date(fim.getFullYear(), fim.getMonth() - 1, 1);
      lista.push({
        ano: fim.getFullYear(), mes: fim.getMonth() + 1,
        nome: `26/${dd(ini.getMonth() + 1)}/${ini.getFullYear()} a 25/${dd(fim.getMonth() + 1)}/${fim.getFullYear()}`,
      });
    } else {
      const nome = fim.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
      lista.push({ ano: fim.getFullYear(), mes: fim.getMonth() + 1, nome: nome.charAt(0).toUpperCase() + nome.slice(1) });
    }
  }
  return lista;
}

function FichaFrequencia({ papel }: { papel: PapelFicha }) {
  const modelo = MODELOS_FICHA[papel];
  const [plano, setPlano] = useState<PlanoAtendimento>('unimed');
  const meses = periodosFicha(plano);
  const [mesSel, setMesSel] = useState(`${meses[0].ano}-${meses[0].mes}`);
  const [aprendentes, setAprendentes] = useState<{ crianca_id: number; nome: string; qtd: number }[]>([]);
  const [crianca, setCrianca] = useState('');
  const [dados, setDados] = useState<DadosFicha | null>(null);
  const [erro, setErro] = useState('');
  const [gerando, setGerando] = useState(false);
  const [ano, mes] = mesSel.split('-').map(Number);

  useEffect(() => {
    setCrianca(''); setDados(null); setErro(''); setAprendentes([]);
    supabase.rpc('aplicador_ficha_aprendentes', { p_plano: plano, p_ano: ano, p_mes: mes }).then(({ data, error }) => {
      if (error) { setErro(explicarErro('carregar as aprendentes do mês', error)); return; }
      const lista = (data ?? []) as { crianca_id: number; nome: string; qtd: number }[];
      setAprendentes(lista);
      if (lista.length === 1) setCrianca(String(lista[0].crianca_id));
    });
  }, [plano, ano, mes]);

  useEffect(() => {
    if (!crianca) { setDados(null); return; }
    supabase.rpc('aplicador_ficha_dados', { p_plano: plano, p_crianca_id: Number(crianca), p_ano: ano, p_mes: mes }).then(({ data, error }) => {
      if (error) { setErro(explicarErro('carregar os atendimentos do mês', error)); return; }
      setDados(data as DadosFicha);
    });
  }, [plano, crianca, ano, mes]);

  const totalMin = dados ? dados.atendimentos.reduce((t, a) => t + minutosDoAtendimento(a), 0) : 0;
  // Ficha Unimed só é liberada depois que o administrador cadastra a senha de autorização do período
  const faltaSenha = plano === 'unimed' && !!dados && !dados.senha;

  async function baixar() {
    if (!dados || faltaSenha) return;
    setGerando(true); setErro('');
    try {
      const bytes = await gerarFichaPdf(dados, papel);
      const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
      const nomeArq = `Frequencia_${semAcento(modelo.nome)}_${NOME_PLANO[plano]}_${semAcento(dados.crianca).replace(/\s+/g, '_')}_${ano}-${String(mes).padStart(2, '0')}.pdf`;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = nomeArq; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) {
      setErro(msgErro(e));
    } finally {
      setGerando(false);
    }
  }

  return (
    <div className={`${cardCls} relative overflow-hidden`}>
      <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: AMARELO_MARCA }} />
      <h2 className="text-lg font-bold text-gray-900">Ficha de frequência</h2>
      <p className="mb-4 text-sm text-gray-500">Gera a ficha do mês já preenchida, pronta para imprimir e colher as assinaturas.</p>
      <div className="space-y-3">
        <div>
          <p className={labelCls}>Ficha de qual atendimento?</p>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de atendimento da ficha">
            {(['unimed', 'beehave'] as PlanoAtendimento[]).map((t) => (
              <button key={t} type="button" role="radio" aria-checked={plano === t}
                onClick={() => { if (t === plano) return; setPlano(t); const m = periodosFicha(t)[0]; setMesSel(`${m.ano}-${m.mes}`); }}
                className={`rounded-xl border-2 px-3 py-2.5 text-sm font-semibold transition ${plano === t ? 'border-gray-900 bg-amber-50 text-gray-900 ring-4 ring-amber-100' : 'border-gray-200 bg-white text-gray-700 hover:border-amber-300'}`}>
                {t === 'unimed' ? 'Plano Unimed' : 'Outro'}
                <span className="block text-xs font-normal text-gray-500">{t === 'unimed' ? 'do dia 26 ao dia 25' : 'do dia 1 ao fim do mês'}</span>
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="ficha-mes" className={labelCls}>{plano === 'unimed' ? 'Período' : 'Mês'}</label>
          <select id="ficha-mes" className={inputCls} value={mesSel} onChange={(e) => setMesSel(e.target.value)}>
            {meses.map((m) => <option key={`${m.ano}-${m.mes}`} value={`${m.ano}-${m.mes}`}>{m.nome}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="ficha-cr" className={labelCls}>Aprendente</label>
          <select id="ficha-cr" className={inputCls} value={crianca} onChange={(e) => setCrianca(e.target.value)} disabled={aprendentes.length === 0}>
            <option value="">{aprendentes.length === 0 ? `Nenhum atendimento ${plano === 'unimed' ? 'pelo plano' : 'de outro tipo'} finalizado neste ${plano === 'unimed' ? 'período' : 'mês'}` : 'Selecione'}</option>
            {aprendentes.map((a) => <option key={a.crianca_id} value={a.crianca_id}>{a.nome} ({a.qtd})</option>)}
          </select>
        </div>
        <AvisoErro texto={erro} />
        {dados && (
          <div className="rounded-xl bg-gray-50 p-3 text-sm text-gray-700 ring-1 ring-gray-100">
            <p><strong>Ficha de {modelo.nome} · {plano === 'unimed' ? 'Plano Unimed' : 'Outro'}</strong></p>
            <p className="mt-1">{dados.atendimentos.length} atendimento(s) · {horasTexto(totalMin)} no {plano === 'unimed' ? 'período' : 'mês'}</p>
            {plano === 'unimed' && dados.senha && <p className="mt-1">Senha de autorização: <strong>{dados.senha}</strong></p>}
            <p className="mt-1 text-xs text-gray-500">
              {plano === 'unimed'
                ? 'Responsável, observações e assinaturas ficam em branco para preencher à mão.'
                : 'Responsável, senha de autorização, observações e assinaturas ficam em branco para preencher à mão.'}
            </p>
          </div>
        )}
        {faltaSenha && (
          <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-300">
            <p className="font-semibold">🔒 Ficha bloqueada: falta a senha de autorização</p>
            <p className="mt-1">A senha da Unimed de {dados?.crianca} para este período ainda não foi cadastrada. Fale com o administrador para liberar a ficha.</p>
          </div>
        )}
        <button type="button" className={`${btnCls} w-full`} disabled={!dados || dados.atendimentos.length === 0 || gerando || faltaSenha} onClick={baixar}>
          {gerando ? 'Gerando…' : faltaSenha ? '🔒 Aguardando a senha do administrador' : '⬇ Baixar ficha (PDF)'}
        </button>
      </div>
    </div>
  );
}

// ===== FavoTempo (cronômetro em forma de favo) =====
// O favo vai "enchendo de mel" ao longo de 1 hora de atendimento.
function FavoTempo({ segundos }: { segundos: number }) {
  const cheio = Math.min(1, segundos / 3600);
  const altura = 230 * cheio;
  return (
    <div className="relative mx-auto my-5 w-48 sm:w-52">
      <svg viewBox="0 0 200 230" className="w-full drop-shadow-sm" aria-hidden="true">
        <defs>
          <clipPath id="favo-tempo">
            <path d="M100 6 L192 58 L192 172 L100 224 L8 172 L8 58 Z" />
          </clipPath>
        </defs>
        <path d="M100 6 L192 58 L192 172 L100 224 L8 172 L8 58 Z" fill="#FFFBEA" />
        <rect x="0" y={230 - altura} width="200" height={altura} fill={AMARELO_MARCA} clipPath="url(#favo-tempo)"
          style={{ transition: 'y 1s linear, height 1s linear' }} />
        <path d="M100 6 L192 58 L192 172 L100 224 L8 172 L8 58 Z" fill="none" stroke="#1A1A1A" strokeWidth="6" strokeLinejoin="round" />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xs font-medium text-gray-600">Tempo de atendimento</span>
        <span className="text-3xl font-extrabold tabular-nums tracking-tight text-gray-900" aria-live="off">{fmtDuracao(segundos)}</span>
      </div>
    </div>
  );
}

// ===== CheckinPanel.tsx =====
interface LocalOpcao {
  id: number;
  crianca_id: number;
  descricao: string;
  endereco: string;
  status: string;
  aplicador_criancas: { nome: string } | null;
}
interface CriancaOpcao {
  id: number;
  nome: string;
}
interface Pendente {
  id: number;
  descricao: string;
}
interface Sessao {
  id: number;
  checkin_em: string;
  checkin_no_local: boolean | null;
  plano?: string | null; // tipo gravado no banco: 'unimed' ou 'beehave' (Outro)
  aplicador_locais: { descricao: string; status: string; aplicador_criancas: { nome: string } | null } | null;
}
interface Feito {
  id: number;
  checkin_em: string;
  checkout_em: string | null;
  duracao_min: number | null;
  status: string;
  resumo: string | null;
  checkout_no_local: boolean | null;
  checkout_endereco?: string | null;
  plano?: string | null;
  aplicador_locais: { descricao: string; status: string; aplicador_criancas: { nome: string } | null } | null;
}

// ===== Padrão de endereço pelo GPS (mapa com alfinete + campos) =====
// Usado no cadastro de local novo e na saída em outro lugar.
function useEnderecoGps() {
  const [rua, setRua] = useState('');
  const [num, setNum] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [status, setStatus] = useState<'' | 'buscando' | 'ok' | 'erro'>('');
  const [inicio, setInicio] = useState<{ lat: number; lng: number; prec?: number } | null>(null);
  const [versao, setVersao] = useState(0);

  async function preencher(p: { lat: number; lng: number }) {
    setStatus('buscando');
    try {
      const e = await enderecoPeloGps(p.lat, p.lng);
      setRua(e.rua); setBairro(e.bairro); setCidade(e.cidade);
      setNum((atual) => atual || e.numero);
      setStatus(e.rua || e.cidade ? 'ok' : 'erro');
    } catch { setStatus('erro'); }
  }
  async function abrir() {
    setStatus('buscando');
    let primeira = true;
    try {
      // O mapa abre na primeira leitura e vai se ajustando sozinho conforme o GPS fica mais preciso
      const pos = await obterPosicaoPrecisa((p) => {
        setInicio({ lat: p.lat, lng: p.lng, prec: p.prec });
        if (primeira) { setVersao((v) => v + 1); primeira = false; }
      });
      await preencher(pos);
    } catch { setStatus('erro'); }
  }
  function limpar() { setRua(''); setNum(''); setBairro(''); setCidade(''); setStatus(''); setInicio(null); }
  const texto = [`${rua.trim()}${num.trim() ? ', ' + num.trim() : ''}`, bairro.trim(), cidade.trim()].filter(Boolean).join(' – ').slice(0, 200);
  return { rua, setRua, num, setNum, bairro, setBairro, cidade, setCidade, status, inicio, versao, preencher, abrir, limpar, texto };
}

function CamposEndereco({ e, idBase, numeroObrigatorio }: { e: ReturnType<typeof useEnderecoGps>; idBase: string; numeroObrigatorio: boolean }) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className={`${labelCls} !mb-0`}>Endereço</p>
        {e.status === 'buscando' && <span className="text-xs text-gray-500">Buscando endereço…</span>}
        {e.status === 'ok' && <span className="text-xs font-medium text-green-700">✓ Endereço encontrado</span>}
      </div>
      {e.inicio && <MapaEndereco key={e.versao} inicio={e.inicio} onPonto={e.preencher} />}
      {e.status === 'erro' && (
        <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Não foi possível achar o endereço pelo GPS aqui. Arraste o mapa, preencha à mão ou toque em "Voltar para minha localização".</p>
      )}
      <div>
        <label htmlFor={`${idBase}-rua`} className="mb-1 block text-xs text-gray-500">Rua</label>
        <input id={`${idBase}-rua`} maxLength={100} className={inputCls} value={e.rua} onChange={(ev) => e.setRua(ev.target.value)} placeholder="Nome da rua" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={`${idBase}-num`} className={`mb-1 block text-xs ${numeroObrigatorio ? 'font-semibold text-gray-800' : 'text-gray-500'}`}>Número{numeroObrigatorio ? ' *' : ''}</label>
          <input id={`${idBase}-num`} maxLength={10} className={`${inputCls} ${!e.num && e.status === 'ok' ? 'border-amber-400 ring-4 ring-amber-100' : ''}`}
            value={e.num} onChange={(ev) => e.setNum(ev.target.value)} placeholder="ou s/n" />
        </div>
        <div className="col-span-2">
          <label htmlFor={`${idBase}-bai`} className="mb-1 block text-xs text-gray-500">Bairro</label>
          <input id={`${idBase}-bai`} maxLength={60} className={inputCls} value={e.bairro} onChange={(ev) => e.setBairro(ev.target.value)} />
        </div>
      </div>
      <div>
        <label htmlFor={`${idBase}-cid`} className="mb-1 block text-xs text-gray-500">Cidade</label>
        <input id={`${idBase}-cid`} maxLength={60} className={inputCls} value={e.cidade} onChange={(ev) => e.setCidade(ev.target.value)} />
      </div>
      <button type="button" disabled={e.status === 'buscando'} onClick={e.abrir}
        className="text-xs font-medium text-gray-500 underline underline-offset-2 hover:text-gray-900 disabled:opacity-50">
        📍 Voltar para minha localização
      </button>
    </div>
  );
}

function CheckinPanel({ perfil }: { perfil: Perfil }) {
  // Endereço de onde o atendimento terminou (só quando termina em outro lugar)
  const fim = useEnderecoGps();
  const [outroFim, setOutroFim] = useState(false);
  // Atividade desenvolvida (só coordenação e supervisão; vai para a ficha de frequência)
  const pedeAtividade = perfil.papel === 'coordenador' || perfil.papel === 'supervisor';
  const [ativ, setAtiv] = useState('');
  const [ativOutro, setAtivOutro] = useState('');
  const [locais, setLocais] = useState<LocalOpcao[]>([]);
  const [criancas, setCriancas] = useState<CriancaOpcao[]>([]);
  const [pendentes, setPendentes] = useState<Pendente[]>([]);
  const [sessao, setSessao] = useState<Sessao | null>(null);
  const [feitos, setFeitos] = useState<Feito[]>([]);
  const [localSel, setLocalSel] = useState<number | null>(null);
  // Plano Unimed ou Beehave (obrigatório no check-in). Já vem marcada a última escolha feita com a aprendente.
  const [plano, setPlano] = useState<PlanoAtendimento | ''>('');
  const chavePlano = (criancaId: number) => `beehave_plano_${perfil.id}_${criancaId}`;
  function ultimoPlano(criancaId: number): PlanoAtendimento | '' {
    try {
      const v = localStorage.getItem(chavePlano(criancaId));
      return v === 'unimed' || v === 'beehave' ? v : '';
    } catch { return ''; }
  }
  // Tipo escolhido no check-in fica guardado no celular até o banco confirmar que gravou certo.
  // Enquanto não confirmar, o atendimento mostra um alerta vermelho e não pode ser finalizado.
  const chavePendente = `beehave_plano_pendente_${perfil.id}`;
  const [planoEsperado, setPlanoEsperado] = useState<PlanoAtendimento | ''>(() => {
    try { const v = localStorage.getItem(`beehave_plano_pendente_${perfil.id}`); return v === 'unimed' || v === 'beehave' ? v : ''; } catch { return ''; }
  });
  const [corrigindoPlano, setCorrigindoPlano] = useState(false);
  const planoEsperadoRef = useRef(planoEsperado);
  planoEsperadoRef.current = planoEsperado;
  function guardarEsperado(v: PlanoAtendimento | '') {
    setPlanoEsperado(v);
    try { if (v) localStorage.setItem(chavePendente, v); else localStorage.removeItem(chavePendente); } catch { /* sem problema */ }
  }
  // Grava o tipo no atendimento em andamento (tenta até 3 vezes).
  // 'fora': o servidor recusou Unimed porque a chegada foi fora das 06:00–20:00 no fuso do local.
  const [foraHorario, setForaHorario] = useState(false);
  async function gravarPlano(valor: PlanoAtendimento): Promise<'ok' | 'fora' | 'erro'> {
    const aqui = aquiRef.current;
    for (let i = 0; i < 3; i++) {
      let { error } = await supabase.rpc('aplicador_definir_plano', {
        p_plano: valor, p_uf: aqui?.uf ?? null, p_lat: aqui?.lat ?? null, p_lng: aqui?.lng ?? null,
      });
      // Banco ainda com a versão antiga da função (só p_plano)
      if (error && /p_uf|function|schema cache/i.test(error.message) && !/UNIMED_FORA_HORARIO/.test(error.message)) {
        ({ error } = await supabase.rpc('aplicador_definir_plano', { p_plano: valor }));
      }
      if (!error) { setForaHorario(false); return 'ok'; }
      if (/UNIMED_FORA_HORARIO/.test(error.message)) { setForaHorario(true); return 'fora'; }
      await new Promise((r) => setTimeout(r, 1200));
    }
    return 'erro';
  }
  async function salvarPlano(criancaId: number): Promise<string> {
    if (!plano) return '';
    try { localStorage.setItem(chavePlano(criancaId), plano); } catch { /* sem problema */ }
    guardarEsperado(plano);
    const r = await gravarPlano(plano);
    if (r === 'fora') { guardarEsperado(''); return ' Atenção: pelo horário do servidor, a chegada foi fora das 06:00–20:00, então este atendimento NÃO pode ser Plano Unimed. Marque como Outro e fale com o administrativo.'; }
    return ''; // a conferência com o banco é feita ao recarregar (alerta vermelho se não bateu)
  }
  // Troca/corrige o tipo durante o atendimento
  async function corrigirPlano(valor: PlanoAtendimento) {
    setCorrigindoPlano(true);
    guardarEsperado(valor);
    if (!aquiRef.current) aquiRef.current = await localAtual(); // app foi reaberto: pega o local de novo para o fuso
    const r = await gravarPlano(valor);
    setCorrigindoPlano(false);
    if (r === 'fora') guardarEsperado('');
    if (r === 'erro') setErro('Não foi possível gravar o tipo do atendimento. Confira a internet e toque de novo.');
    await carregar();
  }
  // Antes de abrir a câmera do check-in: trava de horário (Unimed) e aviso de feriado (todos)
  const [verificando, setVerificando] = useState(false);
  const [avisoFeriado, setAvisoFeriado] = useState<{ nome: string; destino: 'in' | 'novo' } | null>(null);
  // Local do check-in (estado + coordenadas): o servidor usa para saber o fuso horário daquele lugar
  const aquiRef = useRef<LocalAtual | null>(null);
  async function antesDeIniciar(destino: 'in' | 'novo') {
    setErro(''); setInfo('');
    setVerificando(true);
    const aqui = await localAtual();
    aquiRef.current = aqui;
    if (plano === 'unimed') {
      // Quem decide a hora é o SERVIDOR, no fuso do local onde a pessoa está (mudar o relógio do celular não adianta)
      const { data, error } = await supabase.rpc('aplicador_horario_unimed_ok', {
        p_uf: aqui?.uf ?? null, p_lat: aqui?.lat ?? null, p_lng: aqui?.lng ?? null,
      });
      const ok = error ? horarioUnimedOk() : data === true; // se o banco ainda não tiver a função, usa o relógio do celular
      if (!ok) {
        setVerificando(false);
        setErro('Atendimentos pelo Plano Unimed só podem ser iniciados entre 06:00 e 20:00 (horário do local do atendimento).');
        return;
      }
    }
    // Aviso de feriado: no máximo 15 s; se demorar, segue sem aviso (a lista fica guardada para a próxima vez)
    const nome = await Promise.race([feriadoHojeAqui(aqui), new Promise<null>((r) => setTimeout(() => r(null), 15000))]);
    setVerificando(false);
    if (nome) { setAvisoFeriado({ nome, destino }); return; }
    setCamera(destino);
  }

  function EscolhaPlano() {
    return (
      <div className="rounded-xl bg-white p-3 ring-1 ring-amber-200">
        <p className="mb-2 text-sm font-semibold text-gray-900">Este atendimento é:</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo do atendimento">
          {(['unimed', 'beehave'] as PlanoAtendimento[]).map((t) => (
            <button key={t} type="button" role="radio" aria-checked={plano === t} onClick={() => { setPlano(t); setErro(''); }}
              className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold transition ${plano === t ? 'border-gray-900 bg-amber-50 text-gray-900 ring-4 ring-amber-100' : 'border-gray-200 bg-white text-gray-700 hover:border-amber-300'}`}>
              {t === 'unimed' ? 'Plano Unimed' : 'Outro'}
            </button>
          ))}
        </div>
      </div>
    );
  }
  const [camera, setCamera] = useState<null | 'in' | 'novo' | 'out'>(null);
  const [resumo, setResumo] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState('');
  const [erro, setErro] = useState('');
  const [agora, setAgora] = useState(Date.now());
  const [novoAberto, setNovoAberto] = useState(false);
  const [jaCarregou, setJaCarregou] = useState(false); // primeira leitura do banco terminou
  const [nCrianca, setNCrianca] = useState('');
  const [nDesc, setNDesc] = useState('');
  const [nEnd, setNEnd] = useState('');
  const [nObs, setNObs] = useState(''); // observação opcional do lugar novo
  // Endereço do lugar novo (preenchido pelo GPS; o aplicador completa o número)
  const [endRua, setEndRua] = useState('');
  const [endNum, setEndNum] = useState('');
  const [endBairro, setEndBairro] = useState('');
  const [endCidade, setEndCidade] = useState('');
  const [endStatus, setEndStatus] = useState<'' | 'buscando' | 'ok' | 'erro'>('');
  const [mapaInicio, setMapaInicio] = useState<{ lat: number; lng: number; prec?: number } | null>(null);
  const [mapaVersao, setMapaVersao] = useState(0); // força recentralizar o mapa

  // Preenche rua/bairro/cidade a partir de um ponto. Não apaga o número que a pessoa já digitou.
  async function preencherEndereco(p: { lat: number; lng: number }) {
    setEndStatus('buscando');
    try {
      const e = await enderecoPeloGps(p.lat, p.lng);
      setEndRua(e.rua); setEndBairro(e.bairro); setEndCidade(e.cidade);
      setEndNum((atual) => atual || e.numero);
      setEndStatus(e.rua || e.cidade ? 'ok' : 'erro');
    } catch {
      setEndStatus('erro');
    }
  }

  // Abre o mapa na posição do GPS e já busca o endereço
  async function buscarEndereco() {
    setEndStatus('buscando');
    try {
      let primeira = true;
      const pos = await obterPosicaoPrecisa((p) => {
        setMapaInicio({ lat: p.lat, lng: p.lng, prec: p.prec });
        if (primeira) { setMapaVersao((v) => v + 1); primeira = false; }
      });
      await preencherEndereco(pos);
    } catch {
      setEndStatus('erro');
    }
  }

  const carregar = useCallback(async () => {
    const inicioDia = new Date();
    inicioDia.setHours(0, 0, 0, 0);
    const [l, c, p, s, f, a] = await Promise.all([
      supabase
        .from('aplicador_locais')
        .select('id, crianca_id, descricao, endereco, status, aplicador_criancas(nome)')
        .or(`status.eq.aprovado,and(status.eq.pendente,sugerido_por.eq.${perfil.id})`)
        .order('descricao'),
      supabase.from('aplicador_criancas').select('id, nome').order('nome'),
      supabase.from('aplicador_locais').select('id, crianca_id, descricao').eq('sugerido_por', perfil.id).eq('status', 'pendente'),
      supabase
        .from('aplicador_atendimentos')
        .select('id, checkin_em, checkin_no_local, plano, aplicador_locais(descricao, status, aplicador_criancas(nome))')
        .eq('aplicador_id', perfil.id)
        .eq('status', 'em_andamento')
        .maybeSingle(),
      supabase
        .from('aplicador_atendimentos')
        .select('id, checkin_em, checkout_em, duracao_min, status, resumo, checkout_no_local, checkout_endereco, plano, aplicador_locais(descricao, status, aplicador_criancas(nome))')
        .eq('aplicador_id', perfil.id)
        .neq('status', 'em_andamento')
        .gte('checkin_em', inicioDia.toISOString())
        .order('checkin_em', { ascending: false }),
      // Aprendentes atribuídas a mim neste momento
      supabase.from('aplicador_atribuicoes').select('crianca_id').eq('aplicador_id', perfil.id),
    ]);
    // Se o banco ainda não tem o endereço da saída, busca a lista sem ele (o app não trava)
    let feitosRes = f;
    if (f.error && /checkout_endereco|plano/.test(f.error.message)) {
      feitosRes = await supabase
        .from('aplicador_atendimentos')
        .select('id, checkin_em, checkout_em, duracao_min, status, resumo, checkout_no_local, aplicador_locais(descricao, status, aplicador_criancas(nome))')
        .eq('aplicador_id', perfil.id)
        .neq('status', 'em_andamento')
        .gte('checkin_em', inicioDia.toISOString())
        .order('checkin_em', { ascending: false });
    }
    const falha = [l, c, p, s, feitosRes, a].find((r) => r.error);
    if (falha && falha.error) setErro(explicarErro('carregar seus atendimentos', falha.error));
    // Só mostra aprendentes (e locais delas) que continuam atribuídas a mim.
    // Se o administrador remover a atribuição, elas somem desta tela.
    const minhas = new Set(((a.data ?? []) as { crianca_id: number }[]).map((x) => x.crianca_id));
    setLocais(((l.data ?? []) as unknown as LocalOpcao[]).filter((x) => minhas.has(x.crianca_id)));
    setCriancas(((c.data ?? []) as CriancaOpcao[]).filter((x) => minhas.has(x.id)));
    setPendentes(((p.data ?? []) as unknown as (Pendente & { crianca_id: number })[]).filter((x) => minhas.has(x.crianca_id)));
    const sessaoAtual = (s.data ?? null) as unknown as Sessao | null;
    setSessao(sessaoAtual);
    if (!s.error) setJaCarregou(true);
    // Banco confirmou o tipo escolhido: não precisa mais guardar no celular
    if (s.error) { /* sem conexão: não mexe no que está guardado */ }
    else if (!sessaoAtual) guardarEsperado('');
    else if (sessaoAtual.plano && sessaoAtual.plano === planoEsperadoRef.current) guardarEsperado('');
    setFeitos((feitosRes.data ?? []) as unknown as Feito[]);
  }, [perfil.id]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Atualiza a lista quando a pessoa volta para a aba/app (pega mudanças feitas pelo administrador)
  useEffect(() => {
    const aoVoltar = () => { if (document.visibilityState === 'visible') carregar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => document.removeEventListener('visibilitychange', aoVoltar);
  }, [carregar]);

  useEffect(() => {
    if (!sessao) return;
    const t = setInterval(() => setAgora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sessao]);

  async function enviarFoto(foto: Blob, tipo: 'checkin' | 'checkout'): Promise<string> {
    const caminho = `${perfil.id}/${Date.now()}_${tipo}.jpg`;
    const { error } = await supabase.storage.from('aplicador-fotos').upload(caminho, foto, { contentType: 'image/jpeg' });
    if (error) throw new Error(explicarErro('enviar a foto', error));
    return caminho;
  }

  async function fazerCheckin(foto: Blob) {
    if (localSel === null) return;
    setBusy(true);
    setErro('');
    setInfo('Obtendo localização…');
    try {
      const pos = await obterPosicao();
      setInfo('Enviando foto…');
      const caminho = await enviarFoto(foto, 'checkin');
      setInfo('Registrando chegada…');
      const { data, error } = await supabase.rpc('aplicador_checkin', {
        p_local_id: localSel, p_lat: pos.lat, p_lng: pos.lng, p_prec: pos.prec, p_foto: caminho,
      });
      if (error) throw new Error(explicarErro('registrar no sistema', error));
      const avisoPlano = await salvarPlano(locais.find((l) => l.id === localSel)?.crianca_id ?? 0);
      const dentro = (data as { checkin_no_local: boolean }).checkin_no_local;
      setInfo((dentro ? 'Chegada registrada. Presença validada no local.' : 'Chegada registrada, mas você está fora do local cadastrado. O atendimento será sinalizado para revisão.') + avisoPlano);
      setLocalSel(null);
      setPlano('');
      await carregar();
    } catch (e) {
      setInfo('');
      setErro(msgErro(e));
    } finally {
      setCamera(null);
      setBusy(false);
    }
  }

  async function fazerCheckinNovo(foto: Blob) {
    setBusy(true);
    setErro('');
    setInfo('Obtendo localização…');
    try {
      const pos = await obterPosicao();
      setInfo('Enviando foto…');
      const caminho = await enviarFoto(foto, 'checkin');
      setInfo('Registrando chegada e enviando o local para aprovação…');
      const { error } = await supabase.rpc('aplicador_checkin_novo_local', {
        // Ex.: "Casa – casa da avó". Endereço é opcional: o administrador confere pelo mapa e pode corrigir ao aprovar.
        p_crianca_id: Number(nCrianca),
        p_descricao: (nObs.trim() ? `${nDesc.trim()} – ${nObs.trim()}` : nDesc.trim()).slice(0, 80),
        // Ex.: "Rua das Acácias, 245 – Jardim Primavera, Petrolina – PE"
        p_endereco: [`${endRua.trim()}, ${endNum.trim()}`, endBairro.trim(), endCidade.trim()].filter(Boolean).join(' – ').slice(0, 200),
        p_lat: pos.lat, p_lng: pos.lng, p_prec: pos.prec, p_foto: caminho,
      });
      if (error) throw new Error(explicarErro('registrar no sistema', error));
      const avisoPlano = await salvarPlano(Number(nCrianca));
      setInfo('Chegada registrada. A localização foi enviada ao administrador para aprovação. Seu atendimento já pode seguir normalmente.' + avisoPlano);
      setNovoAberto(false);
      setPlano('');
      setNCrianca('');
      setNDesc('');
      setNEnd('');
      setNObs('');
      setEndRua(''); setEndNum(''); setEndBairro(''); setEndCidade(''); setEndStatus(''); setMapaInicio(null);
      await carregar();
    } catch (e) {
      setInfo('');
      setErro(msgErro(e));
    } finally {
      setCamera(null);
      setBusy(false);
    }
  }

  function pedirCheckinNovo() {
    if (!nCrianca) {
      setErro('Escolha a aprendente.');
      return;
    }
    if (nDesc.trim().length < 2) {
      setErro('Toque no tipo de lugar (Casa, Escola, Parque…).');
      return;
    }
    if (endRua.trim().length < 3) {
      setErro('Preencha a rua do endereço (ou toque em "Buscar de novo" para pegar pelo GPS).');
      return;
    }
    if (!endNum.trim()) {
      setErro('Preencha o número do endereço. Se não tiver número, escreva s/n.');
      return;
    }
    if (!plano) {
      setErro('Marque se o atendimento é pelo Plano Unimed ou Outro.');
      return;
    }
    antesDeIniciar('novo');
  }

  async function fazerCheckout(foto: Blob) {
    setBusy(true);
    setErro('');
    setInfo('Obtendo localização…');
    try {
      const pos = await obterPosicao();
      setInfo('Enviando foto…');
      const caminho = await enviarFoto(foto, 'checkout');
      const base = { p_lat: pos.lat, p_lng: pos.lng, p_prec: pos.prec, p_foto: caminho, p_resumo: resumo };
      const endereco = outroFim && fim.rua.trim() ? fim.texto : null;
      const atividade = pedeAtividade ? (ativ === 'Outros' ? ativOutro.trim() : ativ).slice(0, 80) || null : null;
      // A atividade é gravada ANTES de finalizar. Se não gravar, o atendimento não é finalizado (nada se perde).
      let atividadeGravada = !atividade;
      let funcaoNova = true;
      if (atividade) {
        setInfo('Gravando a atividade desenvolvida…');
        for (let i = 0; i < 3 && !atividadeGravada; i++) {
          const { data: okAtiv, error: eAtiv } = await supabase.rpc('aplicador_atividade_em_andamento', { p_atividade: atividade });
          if (eAtiv && /function|schema cache/i.test(eAtiv.message)) { funcaoNova = false; break; } // banco sem a função nova
          if (!eAtiv && okAtiv === true) atividadeGravada = true;
          else await new Promise((r) => setTimeout(r, 1200));
        }
        if (funcaoNova && !atividadeGravada) {
          throw new Error('Não foi possível gravar a atividade desenvolvida. Confira a internet e toque em "Finalizar atendimento" de novo. O atendimento ainda NÃO foi finalizado.');
        }
      }
      setInfo('Finalizando atendimento…');
      let { error } = await supabase.rpc('aplicador_checkout', endereco ? { ...base, p_endereco: endereco } : base);
      // Se o banco ainda não aceita o endereço da saída, finaliza mesmo assim, sem ele
      if (error && endereco && /p_endereco|function|schema cache/i.test(error.message)) {
        ({ error } = await supabase.rpc('aplicador_checkout', base));
      }
      if (error) throw new Error(explicarErro('registrar no sistema', error));
      // Banco ainda sem a função nova: grava a atividade logo depois de finalizar (jeito antigo), avisando se falhar
      let avisoAtiv = '';
      if (atividade && !atividadeGravada) {
        const { error: eAtiv } = await supabase.rpc('aplicador_salvar_atividade', { p_atividade: atividade });
        if (eAtiv) avisoAtiv = ` ATENÇÃO: a atividade "${atividade}" não foi gravada. Avise o administrador para corrigir na ficha.`;
      }
      setResumo('');
      setAtiv(''); setAtivOutro('');
      setOutroFim(false);
      fim.limpar();
      if (avisoAtiv) setErro(avisoAtiv.trim());
      setInfo('Atendimento finalizado. Obrigado!');
      await carregar();
    } catch (e) {
      setInfo('');
      setErro(msgErro(e)); // o resumo continua na tela para tentar de novo
    } finally {
      setCamera(null);
      setBusy(false);
    }
  }

  // Rascunho do resumo e da atividade guardado no celular: se o app fechar, nada se perde
  const chaveRascunho = sessao ? `beehave_rascunho_${perfil.id}_${sessao.id}` : '';
  const rascunhoCarregado = useRef('');
  useEffect(() => {
    if (!chaveRascunho || rascunhoCarregado.current === chaveRascunho) return;
    rascunhoCarregado.current = chaveRascunho;
    try {
      const r = JSON.parse(localStorage.getItem(chaveRascunho) ?? 'null') as { resumo?: string; ativ?: string; ativOutro?: string } | null;
      if (r) { setResumo((a) => a || r.resumo || ''); setAtiv((a) => a || r.ativ || ''); setAtivOutro((a) => a || r.ativOutro || ''); }
    } catch { /* sem rascunho */ }
  }, [chaveRascunho]);
  useEffect(() => {
    if (!chaveRascunho || rascunhoCarregado.current !== chaveRascunho) return;
    try {
      if (resumo || ativ || ativOutro) localStorage.setItem(chaveRascunho, JSON.stringify({ resumo, ativ, ativOutro }));
    } catch { /* sem espaço */ }
  }, [chaveRascunho, resumo, ativ, ativOutro]);
  // Limpa rascunhos de atendimentos que já terminaram
  useEffect(() => {
    if (sessao || !jaCarregou) return; // só limpa depois de confirmar no banco que não há atendimento aberto
    try {
      Object.keys(localStorage).filter((k) => k.startsWith(`beehave_rascunho_${perfil.id}_`)).forEach((k) => localStorage.removeItem(k));
    } catch { /* nada */ }
  }, [sessao, jaCarregou, perfil.id]);

  function pedirCheckout() {
    if (planoDivergente) {
      setErro('Antes de finalizar, confirme se o atendimento é Plano Unimed ou Outro (quadro vermelho acima).');
      return;
    }
    if (pedeAtividade && !ativ) {
      setErro('Escolha a atividade desenvolvida.');
      return;
    }
    if (pedeAtividade && ativ === 'Outros' && ativOutro.trim().length < 3) {
      setErro('Escreva qual atividade foi desenvolvida.');
      return;
    }
    if (resumo.trim().length < 10) {
      setErro('Escreva o resumo da sessão (mínimo de 10 caracteres).');
      return;
    }
    setErro('');
    setCamera('out');
  }

  const segundos = sessao ? Math.max(0, Math.floor((agora - Date.parse(sessao.checkin_em)) / 1000)) : 0;
  // A mensagem de erro aparece embaixo do botão que a pessoa tocou (e não no topo da página)
  const erroPerto = !busy && !camera && (!!sessao || novoAberto || localSel !== null);
  // O tipo gravado no banco é diferente do escolhido no check-in (ou não foi gravado)
  // Também quando o banco está sem tipo nenhum (ex.: gravação falhou e o celular não lembra a escolha)
  const planoDivergente = !!sessao && 'plano' in sessao && (sessao.plano == null || (!!planoEsperado && sessao.plano !== planoEsperado));

  return (
    <div className="space-y-5">
      {avisoFeriado && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="feriado-titulo">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl text-2xl" style={{ backgroundColor: AMARELO_MARCA }} aria-hidden="true">
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /><path d="M12 14v3" /><circle cx="12" cy="18.6" r="0.4" fill="#111827" /></svg>
            </div>
            <h2 id="feriado-titulo" className="text-lg font-bold text-gray-900">Hoje é feriado na sua localidade de atendimento.</h2>
            <p className="mt-2 text-sm text-gray-700">Entre em contato com o Administrativo para conferir se seu atendimento será pago!</p>
            <p className="mt-2 text-xs text-gray-500">Feriado: {avisoFeriado.nome}</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" className={`${btnSecCls} flex items-center justify-center text-center`} onClick={() => setAvisoFeriado(null)}>Voltar</button>
              <button type="button" className={`${btnCls} flex items-center justify-center text-center`} onClick={() => { const d = avisoFeriado.destino; setAvisoFeriado(null); setCamera(d); }}>Entendi, continuar</button>
            </div>
          </div>
        </div>
      )}
      {erro && !erroPerto && <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</div>}
      {info && <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{info}</div>}

      {busy ? (
        <div className={`${cardCls} text-center text-gray-600`}>Processando… não feche a página.</div>
      ) : camera === 'in' ? (
        <Camera titulo="Selfie de chegada" onCapturar={fazerCheckin} onCancelar={() => setCamera(null)} />
      ) : camera === 'novo' ? (
        <Camera titulo="Selfie de chegada (local novo)" onCapturar={fazerCheckinNovo} onCancelar={() => setCamera(null)} />
      ) : camera === 'out' ? (
        <Camera titulo="Selfie de saída" onCapturar={fazerCheckout} onCancelar={() => setCamera(null)} />
      ) : sessao ? (
        <div className={`${cardCls} relative overflow-hidden`}>
          <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: AMARELO_MARCA }} />
          <p className="mb-1 inline-flex items-center gap-2 text-sm font-medium text-green-700">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-400 opacity-60 motion-reduce:animate-none" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-green-500" />
            </span>
            Atendimento em andamento
          </p>
          <h2 className="text-lg font-bold text-gray-900">
            {sessao.aplicador_locais?.aplicador_criancas?.nome ?? 'Atendimento'} · {sessao.aplicador_locais?.descricao}
          </h2>
          <p className="text-sm text-gray-500">Chegada às {fmtDataHora(sessao.checkin_em)}</p>
          {sessao.plano && !planoDivergente && (
            <p className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${sessao.plano === 'unimed' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
              {sessao.plano === 'unimed' ? 'Plano Unimed' : 'Outro'}
            </p>
          )}
          {planoDivergente && (
            <div role="alert" className="mt-3 rounded-xl bg-red-50 p-3 ring-2 ring-red-300">
              <p className="text-sm font-bold text-red-800">⚠ O tipo deste atendimento não foi registrado corretamente</p>
              <p className="mt-1 text-sm text-red-800">
                {planoEsperado
                  ? <>Você escolheu <strong>{planoEsperado === 'unimed' ? 'Plano Unimed' : 'Outro'}</strong>, mas o sistema está com <strong>{sessao.plano === 'unimed' ? 'Plano Unimed' : sessao.plano ? 'Outro' : 'nenhum'}</strong>.</>
                  : <>O sistema está sem o tipo deste atendimento.</>}
                {' '}Confirme abaixo. Sem isso, o atendimento não pode ser finalizado.
              </p>
              {foraHorario && (
                <p className="mt-2 rounded-lg bg-white p-2 text-sm font-semibold text-red-800 ring-1 ring-red-200">
                  Pelo horário do servidor, a chegada foi fora das 06:00–20:00 no local do atendimento. Ele não pode ser Plano Unimed: marque "É Outro" e fale com o administrativo.
                </p>
              )}
              <div className="mt-3 grid grid-cols-2 gap-2">
                {(['unimed', 'beehave'] as PlanoAtendimento[]).map((t) => (
                  <button key={t} type="button" disabled={corrigindoPlano} onClick={() => corrigirPlano(t)}
                    className={`${t === planoEsperado ? btnCls : btnSecCls} flex items-center justify-center text-center`}>
                    {corrigindoPlano ? 'Gravando…' : t === 'unimed' ? 'É Plano Unimed' : 'É Outro'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {sessao.aplicador_locais?.status === 'pendente' && (
            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
              Local novo aguardando aprovação do administrador. Este atendimento ficará marcado para revisão até a aprovação.
            </p>
          )}
          <FavoTempo segundos={segundos} />
          {pedeAtividade && (
            <div className="mb-3 space-y-2 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
              <p className="text-sm font-semibold text-gray-900">Atividade desenvolvida</p>
              <p className="text-xs text-gray-600">Vai para a ficha de frequência.</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Atividade desenvolvida">
                {[...ATIVIDADES_PADRAO, 'Outros'].map((t) => (
                  <button key={t} type="button" role="radio" aria-checked={ativ === t} onClick={() => setAtiv(t)}
                    className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${ativ === t ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-amber-50'}`}>
                    {t}
                  </button>
                ))}
              </div>
              {ativ === 'Outros' && (
                <div>
                  <label htmlFor="ativ-outro" className="mb-1 block text-xs font-semibold text-gray-800">Qual atividade?</label>
                  <input id="ativ-outro" maxLength={80} className={inputCls} value={ativOutro} onChange={(e) => setAtivOutro(e.target.value)}
                    placeholder="Ex.: Visita escolar, Transição de equipe" />
                </div>
              )}
            </div>
          )}
          <div className="mb-3 space-y-3 rounded-xl bg-sky-50 p-3">
            <p className="text-sm font-semibold text-sky-950">Onde você está terminando?</p>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Onde você está terminando">
              <button type="button" role="radio" aria-checked={!outroFim}
                onClick={() => { setOutroFim(false); fim.limpar(); }}
                className={`rounded-xl border-2 p-3 text-left text-sm transition ${!outroFim ? 'border-gray-900 bg-white ring-4 ring-sky-100' : 'border-sky-200 bg-white/70 hover:border-sky-300'}`}>
                <span className="block font-semibold text-gray-900">✓ Aqui mesmo</span>
                <span className="block text-xs text-gray-500">No mesmo lugar onde comecei</span>
              </button>
              <button type="button" role="radio" aria-checked={outroFim}
                onClick={() => { if (!outroFim) { setOutroFim(true); fim.limpar(); fim.abrir(); } }}
                className={`rounded-xl border-2 p-3 text-left text-sm transition ${outroFim ? 'border-gray-900 bg-white ring-4 ring-sky-100' : 'border-sky-200 bg-white/70 hover:border-sky-300'}`}>
                <span className="block font-semibold text-gray-900">📍 Outro lugar</span>
                <span className="block text-xs text-gray-500">Ex.: comecei na escola e terminei em casa</span>
              </button>
            </div>
            {outroFim && (
              <div className="space-y-2 rounded-xl bg-white p-3 ring-1 ring-sky-200">
                <p className="text-xs text-sky-900">Marque no mapa onde você está terminando. Isso fica registrado no atendimento.</p>
                <CamposEndereco e={fim} idBase="fim" numeroObrigatorio={false} />
              </div>
            )}
          </div>
          <label htmlFor="resumo" className="mb-1 block text-sm font-medium text-gray-700">Resumo da sessão (3 a 4 linhas)</label>
          <textarea id="resumo" rows={5} maxLength={400} value={resumo} onChange={(e) => setResumo(e.target.value)}
            placeholder="O que foi trabalhado e como a aprendente respondeu."
            className={inputCls} />
          <p className="mb-3 text-right text-xs text-gray-500">{resumo.length}/400</p>
          <button className={`${btnDangerCls} w-full`} onClick={pedirCheckout}>Finalizar atendimento</button>
          {erro && <p role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{erro}</p>}
        </div>
      ) : (
        <div className={cardCls}>
          <h2 className="mb-3 text-lg font-bold text-gray-900">Novo atendimento</h2>
          {criancas.length === 0 ? (
            <p className="text-sm text-gray-600">Nenhuma aprendente atribuída a você ainda. Fale com o administrador.</p>
          ) : (
            <div className="space-y-2">
              {/* Cada aprendente com os locais dela e a opção de atender em outro lugar */}
              {criancas.map((c) => {
                const locaisDela = locais.filter((l) => l.crianca_id === c.id);
                const formAberto = novoAberto && nCrianca === String(c.id);
                return (
                  <div key={c.id} className="rounded-2xl bg-gray-50/70 p-3 ring-1 ring-gray-100">
                    <p className="mb-2 px-1 font-semibold text-gray-900">{c.nome}</p>
                    <div className="space-y-2">
                      {locaisDela.map((l) => (
                        <button key={l.id} type="button" onClick={() => { if (localSel !== l.id) setPlano(ultimoPlano(c.id)); setLocalSel(l.id); setNovoAberto(false); }}
                          className={`block w-full rounded-xl border-2 p-3 text-left transition ${localSel === l.id ? 'border-gray-900 bg-amber-50 ring-4 ring-amber-100' : 'border-gray-200 bg-white hover:border-amber-300'}`}>
                          <span className="font-medium text-gray-900">{l.descricao}</span>
                          <span className="block text-sm text-gray-500">
                            {l.endereco}{l.status === 'pendente' ? ' · aguardando aprovação do administrador' : ''}
                          </span>
                        </button>
                      ))}
                      {/* Logo depois de escolher a aprendente (pelo local): plano ou Beehave */}
                      {!formAberto && locaisDela.some((l) => l.id === localSel) && (
                        <>
                          <EscolhaPlano />
                          <button className={`${btnCls} w-full`} disabled={verificando} onClick={() => {
                            if (!plano) { setErro('Marque se o atendimento é pelo Plano Unimed ou Outro.'); return; }
                            antesDeIniciar('in');
                          }}>
                            {verificando ? 'Verificando…' : 'Cheguei ao local'}
                          </button>
                          {erro && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{erro}</p>}
                        </>
                      )}
                      {locaisDela.length === 0 && !formAberto && (
                        <p className="px-1 text-sm text-amber-800">Ainda não tem local cadastrado.</p>
                      )}

                      {!formAberto ? (
                        <button type="button"
                          onClick={() => { setErro(''); setInfo(''); setLocalSel(null); setNCrianca(String(c.id)); setNDesc(''); setNEnd(''); setNObs(''); setEndRua(''); setEndNum(''); setEndBairro(''); setEndCidade(''); setMapaInicio(null); setPlano(ultimoPlano(c.id)); setNovoAberto(true); buscarEndereco(); }}
                          className="w-full rounded-xl border-2 border-dashed border-amber-300 bg-white px-3 py-2.5 text-left text-sm font-medium text-amber-900 transition hover:border-amber-400 hover:bg-amber-50">
                          + {locaisDela.length === 0 ? 'Cadastrar o local onde estou' : 'Estou em outro lugar (casa, praça, shopping…)'}
                        </button>
                      ) : (
                        <div className="space-y-3 rounded-xl bg-white p-3 ring-1 ring-amber-200">
                          <p className="text-sm text-gray-600">
                            Sua localização atual e a selfie vão para o administrador aprovar este local. O atendimento já começa normalmente.
                          </p>
                          <EscolhaPlano />
                          <fieldset>
                            <legend className={labelCls}>Que lugar é este?</legend>
                            <div className="flex flex-wrap gap-2">
                              {TIPOS_LOCAL.map((t) => (
                                <button key={t} type="button" onClick={() => setNDesc(t)}
                                  className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition ${nDesc === t ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-amber-50'}`}>
                                  {t}
                                </button>
                              ))}
                            </div>
                          </fieldset>
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <p className={`${labelCls} !mb-0`}>Endereço</p>
                              {endStatus === 'buscando' && <span className="text-xs text-gray-500">Buscando endereço…</span>}
                              {endStatus === 'ok' && <span className="text-xs font-medium text-green-700">✓ Endereço encontrado</span>}
                            </div>
                            {mapaInicio && <MapaEndereco key={mapaVersao} inicio={mapaInicio} onPonto={preencherEndereco} />}
                            {endStatus === 'erro' && (
                              <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">Não foi possível achar o endereço pelo GPS aqui. Arraste o mapa, preencha à mão ou toque em "Buscar de novo".</p>
                            )}
                            <div>
                              <label htmlFor={`n-rua-${c.id}`} className="mb-1 block text-xs text-gray-500">Rua</label>
                              <input id={`n-rua-${c.id}`} maxLength={100} className={inputCls} value={endRua} onChange={(e) => setEndRua(e.target.value)} placeholder="Nome da rua" />
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <div>
                                <label htmlFor={`n-num-${c.id}`} className="mb-1 block text-xs font-semibold text-gray-800">Número *</label>
                                <input id={`n-num-${c.id}`} maxLength={10} inputMode="text" className={`${inputCls} ${!endNum && endStatus === 'ok' ? 'border-amber-400 ring-4 ring-amber-100' : ''}`}
                                  value={endNum} onChange={(e) => setEndNum(e.target.value)} placeholder="ou s/n" />
                              </div>
                              <div className="col-span-2">
                                <label htmlFor={`n-bai-${c.id}`} className="mb-1 block text-xs text-gray-500">Bairro</label>
                                <input id={`n-bai-${c.id}`} maxLength={60} className={inputCls} value={endBairro} onChange={(e) => setEndBairro(e.target.value)} />
                              </div>
                            </div>
                            <div>
                              <label htmlFor={`n-cid-${c.id}`} className="mb-1 block text-xs text-gray-500">Cidade</label>
                              <input id={`n-cid-${c.id}`} maxLength={60} className={inputCls} value={endCidade} onChange={(e) => setEndCidade(e.target.value)} />
                            </div>
                            <button type="button" disabled={endStatus === 'buscando'} onClick={buscarEndereco}
                              className="text-xs font-medium text-gray-500 underline underline-offset-2 hover:text-gray-900 disabled:opacity-50">
                              📍 Voltar para minha localização
                            </button>
                          </div>
                          <div>
                            <label htmlFor={`n-obs-${c.id}`} className={labelCls}>Observação (opcional)</label>
                            <input id={`n-obs-${c.id}`} maxLength={60} className={inputCls} value={nObs} onChange={(e) => setNObs(e.target.value)}
                              placeholder="Ex.: casa da avó, Escola Sol, Praça da Matriz" />
                          </div>
                          <div className="flex gap-2">
                            <button type="button" className={`${btnCls} flex-1`} disabled={verificando} onClick={pedirCheckinNovo}>{verificando ? 'Verificando…' : 'Cheguei a este lugar'}</button>
                            <button type="button" className={btnSecCls} onClick={() => setNovoAberto(false)}>Cancelar</button>
                          </div>
                          {erro && <p role="alert" className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{erro}</p>}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {locais.length > 0 && !novoAberto && localSel === null && (
                <p className="pt-1 text-center text-sm text-gray-500">Toque no local onde você está para começar.</p>
              )}

              {pendentes.length > 0 && (
                <p className="pt-2 text-xs text-gray-500">
                  Aguardando aprovação do administrador: {pendentes.map((p) => p.descricao).join(', ')}.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <div className={cardCls}>
        <h2 className="mb-2 text-lg font-bold text-gray-900">Realizados hoje</h2>
        {feitos.length === 0 ? (
          <p className="text-sm text-gray-500">Nenhum atendimento finalizado hoje.</p>
        ) : (
          feitos.map((f) => (
            <div key={f.id} className="border-t border-gray-100 py-3 first:border-0">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-gray-900">{f.aplicador_locais?.aplicador_criancas?.nome} · {f.aplicador_locais?.descricao}</strong>
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${f.status === 'finalizado' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                  {f.status === 'finalizado' ? 'Validado' : 'Revisar'}
                </span>
              </div>
              <p className="text-sm text-gray-500">{fmtDataHora(f.checkin_em)} até {fmtDataHora(f.checkout_em)} ({f.duracao_min} min)</p>
              {f.plano && (
                <p className={`mt-1 mr-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${f.plano === 'unimed' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
                  {f.plano === 'unimed' ? 'Plano Unimed' : 'Outro'}
                </p>
              )}
              {(f.checkout_no_local === false || f.checkout_endereco) && (
                <p className="mt-1 inline-block rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-sky-200">
                  Terminou em outro local{f.checkout_endereco ? `: ${f.checkout_endereco}` : ''}
                </p>
              )}
              {f.aplicador_locais?.status === 'pendente' && (
                <p className="text-xs text-amber-800">Local aguardando aprovação do administrador.</p>
              )}
              <p className="mt-1 text-sm text-gray-700">{f.resumo}</p>
            </div>
          ))
        )}
      </div>

      {/* Supervisor e coordenador veem os atendimentos das pessoas das suas equipes */}
      {(perfil.papel === 'supervisor' || perfil.papel === 'coordenador') && <EquipeAtendimentos />}

      {/* Ficha de frequência do mês (aplicação, coordenação ou supervisão, conforme o papel) */}
      {(perfil.papel === 'aplicador' || perfil.papel === 'coordenador' || perfil.papel === 'supervisor') && (
        <FichaFrequencia papel={perfil.papel} />
      )}
    </div>
  );
}


// ===== EquipeAtendimentos (supervisor e coordenador) =====
// Supervisor vê os atendimentos do coordenador e dos aplicadores das equipes dele.
// Coordenador vê os atendimentos dos aplicadores das equipes dele.
interface MinhaEquipe { id: number; nome: string; crianca_nome: string; meu_papel: string }
interface AtendEquipe {
  id: number; equipe_nome: string; profissional_nome: string; profissional_papel: Papel;
  crianca_nome: string; local_descricao: string | null; checkin_em: string; checkout_em: string | null;
  duracao_min: number | null; status: string; resumo: string | null;
}
const POR_PAGINA_EQUIPE = 10;

function EquipeAtendimentos() {
  const [equipes, setEquipes] = useState<MinhaEquipe[]>([]);
  const [fEquipe, setFEquipe] = useState('');
  const [linhas, setLinhas] = useState<AtendEquipe[]>([]);
  const [pagina, setPagina] = useState(0);
  const [erro, setErro] = useState('');

  useEffect(() => {
    supabase.rpc('aplicador_minhas_equipes').then(({ data, error }) => {
      if (error) { setErro(explicarErro('carregar suas equipes', error)); return; }
      setEquipes((data ?? []) as MinhaEquipe[]);
    });
  }, []);

  useEffect(() => {
    if (equipes.length === 0) return;
    supabase.rpc('aplicador_atendimentos_equipe', { p_equipe_id: fEquipe ? Number(fEquipe) : null })
      .then(({ data, error }) => {
        if (error) { setErro(explicarErro('carregar os atendimentos da equipe', error)); return; }
        setLinhas((data ?? []) as AtendEquipe[]);
        setPagina(0);
      });
  }, [fEquipe, equipes.length]);

  if (equipes.length === 0 && !erro) return null;

  const paginas = Math.max(1, Math.ceil(linhas.length / POR_PAGINA_EQUIPE));
  const visiveis = linhas.slice(pagina * POR_PAGINA_EQUIPE, pagina * POR_PAGINA_EQUIPE + POR_PAGINA_EQUIPE);

  return (
    <div className={cardCls}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Atendimentos da equipe</h2>
          <p className="text-sm text-gray-500">Resumos registrados pelas pessoas que você acompanha.</p>
        </div>
        <div className="w-full sm:w-64">
          <label htmlFor="eq-filtro" className={labelCls}>Equipe</label>
          <select id="eq-filtro" className={inputCls} value={fEquipe} onChange={(e) => setFEquipe(e.target.value)}>
            <option value="">Todas as minhas equipes</option>
            {equipes.map((e) => <option key={e.id} value={e.id}>{e.nome} ({e.crianca_nome})</option>)}
          </select>
        </div>
      </div>
      {erro && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{erro}</p>}
      {visiveis.length === 0 && !erro && <p className="text-sm text-gray-500">Nenhum atendimento registrado ainda por esta equipe.</p>}
      <div className="space-y-3">
        {visiveis.map((l) => (
          <div key={l.id} className="relative overflow-hidden rounded-2xl bg-gray-50/70 p-4 pl-5 ring-1 ring-gray-100">
            <div className={`absolute inset-y-0 left-0 w-1.5 ${l.status === 'finalizado' ? 'bg-green-500' : l.status === 'revisar' ? 'bg-red-500' : 'bg-blue-500'}`} />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-gray-900">{l.profissional_nome} <span className="font-normal text-gray-500">({NOME_PAPEL[l.profissional_papel] ?? l.profissional_papel})</span></strong>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${l.status === 'finalizado' ? 'bg-green-100 text-green-800' : l.status === 'revisar' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}`}>
                {l.status === 'finalizado' ? 'Validado' : l.status === 'revisar' ? 'Revisar' : 'Em andamento'}
              </span>
            </div>
            <p className="text-sm text-gray-600">
              {l.crianca_nome}{l.local_descricao ? ` · ${l.local_descricao}` : ''} · {fmtDataHora(l.checkin_em)} até {fmtDataHora(l.checkout_em)}
              {l.duracao_min !== null && ` (${l.duracao_min} min)`}
            </p>
            <p className="text-xs text-gray-500">Equipe: {l.equipe_nome}</p>
            {l.resumo && <p className="mt-2 text-sm text-gray-800">{l.resumo}</p>}
          </div>
        ))}
      </div>
      {linhas.length > POR_PAGINA_EQUIPE && (
        <div className="mt-4 flex items-center justify-center gap-3">
          <button className={btnSecCls} disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Anterior</button>
          <span className="text-sm text-gray-600">Página {pagina + 1} de {paginas}</span>
          <button className={btnSecCls} disabled={pagina + 1 >= paginas} onClick={() => setPagina(pagina + 1)}>Próxima</button>
        </div>
      )}
    </div>
  );
}

// ===== AdminPanel.tsx =====
type Aba = 'atendimentos' | 'locais' | 'aplicadores' | 'criancas' | 'atribuicoes' | 'equipes' | 'senhas' | 'feriados';

// ===== Limpeza automática das selfies (o termo de uso promete apagar depois de 6 meses) =====
// Roda sozinha quando um administrador abre o painel, no máximo uma vez por dia em cada aparelho.
const MESES_GUARDA_SELFIE = 6;
async function limparSelfiesAntigas(): Promise<number> {
  const limite = new Date();
  limite.setMonth(limite.getMonth() - MESES_GUARDA_SELFIE);
  const bucket = supabase.storage.from('aplicador-fotos');
  let apagadas = 0;
  // 1) Fotos ligadas a atendimentos com mais de 6 meses: apaga o arquivo e tira o vínculo do atendimento
  for (let rodada = 0; rodada < 10; rodada++) {
    const { data, error } = await supabase.from('aplicador_atendimentos')
      .select('id, checkin_foto, checkout_foto')
      .lt('checkin_em', limite.toISOString())
      .or('checkin_foto.not.is.null,checkout_foto.not.is.null')
      .limit(200);
    if (error || !data || data.length === 0) break;
    const linhas = data as { id: number; checkin_foto: string | null; checkout_foto: string | null }[];
    const caminhos = linhas.flatMap((l) => [l.checkin_foto, l.checkout_foto]).filter((c): c is string => !!c);
    for (let i = 0; i < caminhos.length; i += 100) {
      const { error: eDel } = await bucket.remove(caminhos.slice(i, i + 100));
      if (eDel) return apagadas; // tenta de novo outro dia
    }
    const { error: eUp } = await supabase.from('aplicador_atendimentos')
      .update({ checkin_foto: null, checkout_foto: null }).in('id', linhas.map((l) => l.id));
    if (eUp) return apagadas;
    apagadas += caminhos.length;
    if (linhas.length < 200) break;
  }
  // 2) Fotos soltas (ex.: tirada, mas o atendimento não foi registrado). O nome do arquivo guarda a data.
  const { data: pastas } = await bucket.list('', { limit: 1000 });
  for (const pasta of pastas ?? []) {
    const { data: arquivos } = await bucket.list(pasta.name, { limit: 1000 });
    const velhos = (arquivos ?? [])
      .filter((a) => { const ms = Number(a.name.split('_')[0]); return ms > 0 && ms < limite.getTime(); })
      .map((a) => `${pasta.name}/${a.name}`);
    for (let i = 0; i < velhos.length; i += 100) {
      const { error } = await bucket.remove(velhos.slice(i, i + 100));
      if (!error) apagadas += velhos.slice(i, i + 100).length;
    }
  }
  if (apagadas > 0) supabase.rpc('aplicador_registrar', { p_acao: 'apagou_selfies_antigas', p_detalhe: { quantidade: apagadas } });
  return apagadas;
}

function AdminPanel({ perfil }: { perfil: Perfil }) {
  const [avisoLimpeza, setAvisoLimpeza] = useState('');
  useEffect(() => {
    if (perfil.papel !== 'admin') return;
    const chave = 'beehave_limpeza_selfies';
    const hoje = new Date().toISOString().slice(0, 10);
    try { if (localStorage.getItem(chave) === hoje) return; } catch { /* segue */ }
    limparSelfiesAntigas().then((n) => {
      try { localStorage.setItem(chave, hoje); } catch { /* nada */ }
      if (n > 0) setAvisoLimpeza(`${n} selfie(s) com mais de ${MESES_GUARDA_SELFIE} meses foram apagadas automaticamente, como diz o termo de uso.`);
    }).catch(() => { /* tenta de novo na próxima vez */ });
  }, [perfil.papel]);
  const leitura = perfil.papel !== 'admin' && perfil.papel !== 'aplicador';
  const [pend, setPend] = useState(0);
  const contarPendentes = useCallback(async () => {
    if (perfil.papel !== 'admin') return;
    const { count } = await supabase.from('aplicador_locais').select('id', { count: 'exact', head: true }).eq('status', 'pendente');
    setPend(count ?? 0);
  }, [perfil.papel]);
  const abas: { id: Aba; nome: string }[] = leitura
    ? [{ id: 'atendimentos', nome: 'Atendimentos' }]
    : [
        { id: 'atendimentos', nome: 'Atendimentos' },
        { id: 'locais', nome: pend > 0 ? `Locais pendentes (${pend})` : 'Locais pendentes' },
        { id: 'aplicadores', nome: 'Aplicadores' },
        { id: 'criancas', nome: 'Aprendentes e locais' },
        { id: 'atribuicoes', nome: 'Atribuições' },
        { id: 'equipes', nome: 'Equipes' },
        { id: 'senhas', nome: 'Senhas Unimed' },
        { id: 'feriados', nome: 'Feriados' },
      ];
  const [aba, setAba] = useState<Aba>('atendimentos');
  useEffect(() => { contarPendentes(); }, [contarPendentes, aba]);

  return (
    <div>
      {avisoLimpeza && <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">{avisoLimpeza}</p>}
      <nav className="mb-5 flex flex-wrap gap-2" aria-label="Seções">
        {abas.map((a) => (
          <button key={a.id} onClick={() => setAba(a.id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${aba === a.id ? 'bg-gray-900 text-white shadow-sm' : 'bg-white text-gray-700 ring-1 ring-gray-200 hover:bg-amber-50 hover:ring-amber-200'}`}>
            {a.nome}
          </button>
        ))}
      </nav>
      {aba === 'atendimentos' && <AbaAtendimentos leitura={leitura} />}
      {aba === 'locais' && <AbaLocaisPendentes onMudou={contarPendentes} />}
      {aba === 'aplicadores' && <AbaAplicadores meuId={perfil.id} />}
      {aba === 'criancas' && <AbaCriancas />}
      {aba === 'atribuicoes' && <AbaAtribuicoes />}
      {aba === 'equipes' && <AbaEquipes />}
      {aba === 'senhas' && <AbaSenhasUnimed />}
      {aba === 'feriados' && <AbaFeriados />}
    </div>
  );
}

/* ====================== FERIADOS (decretos de última hora) ====================== */
// Os nacionais, estaduais e municipais fixos já são avisados sozinhos. Aqui o admin cadastra os decretados
// de última hora (ex.: prefeitura decretou feriado amanhã). Vale para o estado inteiro ou só para uma cidade.
const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];
interface FeriadoExtra { id: number; data: string; uf: string; cidade: string | null; nome: string }

function AbaFeriados() {
  const [lista, setLista] = useState<FeriadoExtra[]>([]);
  const [data, setData] = useState('');
  const [uf, setUf] = useState('PE');
  const [cidade, setCidade] = useState('');
  const [nome, setNome] = useState('');
  const [cidadesUf, setCidadesUf] = useState<string[]>([]);
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [tentativa, setTentativa] = useState(0);
  const [verAntigos, setVerAntigos] = useState(false);
  const hoje = dataISO(new Date());

  useEffect(() => {
    setErro('');
    let q = supabase.from('aplicador_feriados_extra').select('id, data, uf, cidade, nome').order('data', { ascending: !verAntigos });
    if (!verAntigos) q = q.gte('data', hoje);
    q.limit(100).then(({ data: d, error }) => {
      if (error) { setErro(explicarErro('carregar os feriados cadastrados', error)); return; }
      setLista((d ?? []) as FeriadoExtra[]);
    });
  }, [tentativa, verAntigos, hoje]);

  // Lista de cidades do estado (IBGE) para sugerir o nome certinho
  useEffect(() => {
    setCidadesUf([]);
    fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`)
      .then((r) => (r.ok ? r.json() : []))
      .then((l: { nome: string }[]) => setCidadesUf(l.map((x) => x.nome)))
      .catch(() => { /* sem sugestões, digita à mão */ });
  }, [uf]);

  async function salvar() {
    setErro(''); setMsg('');
    if (!data) { setErro('Escolha a data do feriado.'); return; }
    if (nome.trim().length < 2) { setErro('Escreva o nome do feriado (ex.: Feriado decretado pela prefeitura).'); return; }
    const c = cidade.trim();
    if (c && cidadesUf.length > 0 && !cidadesUf.some((x) => semAcento(x) === semAcento(c))) {
      setErro(`Não encontrei a cidade "${c}" em ${uf}. Escolha um nome da lista de sugestões.`);
      return;
    }
    setSalvando(true);
    const { error } = await supabase.from('aplicador_feriados_extra').insert({ data, uf, cidade: c || null, nome: nome.trim().slice(0, 80) });
    setSalvando(false);
    if (error) { setErro(explicarErro('salvar o feriado', error)); return; }
    setMsg(`Feriado salvo. Quem fizer check-in ${c ? `em ${c}` : `em qualquer cidade de ${uf}`} no dia ${data.split('-').reverse().join('/')} vai receber o aviso.`);
    setData(''); setCidade(''); setNome('');
    setTentativa((t) => t + 1);
  }

  async function remover(f: FeriadoExtra) {
    if (!(await confirmar(`Remover o feriado "${f.nome}" de ${f.data.split('-').reverse().join('/')}?`, 'Remover'))) return;
    const { error } = await supabase.from('aplicador_feriados_extra').delete().eq('id', f.id);
    if (error) { setErro(explicarErro('remover o feriado', error)); return; }
    setLista((l) => l.filter((x) => x.id !== f.id));
    setMsg('Feriado removido.');
  }

  return (
    <div className="space-y-4">
      <div className={`${cardCls} space-y-3`}>
        <div>
          <h2 className="text-lg font-bold text-gray-900">Feriados decretados</h2>
          <p className="text-sm text-gray-500">
            Os feriados nacionais, estaduais e municipais de data fixa já são avisados sozinhos. Cadastre aqui os decretados de última hora.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="fe-data" className={labelCls}>Data</label>
            <input id="fe-data" type="date" min={hoje} className={inputCls} value={data} onChange={(e) => setData(e.target.value)} />
          </div>
          <div>
            <label htmlFor="fe-uf" className={labelCls}>Estado</label>
            <select id="fe-uf" className={inputCls} value={uf} onChange={(e) => { setUf(e.target.value); setCidade(''); }}>
              {UFS.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="fe-cid" className={labelCls}>Cidade</label>
            <input id="fe-cid" list="fe-cidades" maxLength={60} className={inputCls} value={cidade} onChange={(e) => setCidade(e.target.value)}
              placeholder="Deixe em branco para o estado inteiro" />
            <datalist id="fe-cidades">{cidadesUf.map((x) => <option key={x} value={x} />)}</datalist>
          </div>
          <div>
            <label htmlFor="fe-nome" className={labelCls}>Nome do feriado</label>
            <input id="fe-nome" maxLength={80} className={inputCls} value={nome} onChange={(e) => setNome(e.target.value)}
              placeholder="Ex.: Feriado decretado pela prefeitura" />
          </div>
        </div>
        <AvisoErro texto={erro} />
        {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}
        <button type="button" className={`${btnCls} w-full sm:w-auto`} disabled={salvando} onClick={salvar}>
          {salvando ? 'Salvando…' : 'Salvar feriado'}
        </button>
      </div>

      <div className={cardCls}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-gray-900">{verAntigos ? 'Todos os feriados cadastrados' : 'Próximos feriados cadastrados'}</h3>
          <button type="button" className="text-sm font-medium text-gray-500 underline underline-offset-2 hover:text-gray-900" onClick={() => setVerAntigos((v) => !v)}>
            {verAntigos ? 'Ver só os próximos' : 'Ver também os antigos'}
          </button>
        </div>
        {lista.length === 0 && <p className="text-sm text-gray-600">Nenhum feriado cadastrado.</p>}
        {lista.map((f) => (
          <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 py-3 first:border-0">
            <div>
              <p className="font-semibold text-gray-900">{f.data.split('-').reverse().join('/')} · {f.nome}</p>
              <p className="text-sm text-gray-500">{f.cidade ? `${f.cidade} – ${f.uf}` : `Estado inteiro (${f.uf})`}</p>
            </div>
            <button type="button" className={btnSecCls} onClick={() => remover(f)}>Remover</button>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ====================== SENHAS UNIMED ====================== */
// Uma senha de autorização por aprendente para cada período da Unimed (dia 26 ao dia 25).
// Vale para as 3 fichas (aplicação, coordenação e supervisão) e sai automaticamente no PDF.
function AbaSenhasUnimed() {
  const periodos = periodosFicha('unimed');
  const [perSel, setPerSel] = useState(`${periodos[0].ano}-${periodos[0].mes}`);
  const [ano, mes] = perSel.split('-').map(Number);
  const [criancas, setCriancas] = useState<Opcao[]>([]);
  const [salvas, setSalvas] = useState<Record<string, string>>({});
  const [campos, setCampos] = useState<Record<string, string>>({});
  const [erro, setErro] = useState('');
  const [msg, setMsg] = useState('');
  const [salvando, setSalvando] = useState('');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    setErro(''); setMsg('');
    Promise.all([
      supabase.from('aplicador_criancas').select('id, nome').order('nome'),
      supabase.from('aplicador_senhas_unimed').select('crianca_id, senha').eq('ano', ano).eq('mes', mes),
    ]).then(([c, sn]) => {
      const f = c.error ?? sn.error;
      if (f) setErro(explicarErro('carregar as senhas da Unimed', f));
      setCriancas((c.data ?? []) as Opcao[]);
      const m: Record<string, string> = {};
      for (const x of (sn.data ?? []) as { crianca_id: number; senha: string }[]) m[String(x.crianca_id)] = x.senha;
      setSalvas(m); setCampos(m);
    });
  }, [ano, mes, tentativa]);

  async function salvar(id: string, nome: string) {
    const senha = (campos[id] ?? '').trim();
    setMsg(''); setErro('');
    setSalvando(id);
    const { error } = senha
      ? await supabase.from('aplicador_senhas_unimed').upsert({ crianca_id: Number(id), ano, mes, senha: senha.slice(0, 40) }, { onConflict: 'crianca_id,ano,mes' })
      : await supabase.from('aplicador_senhas_unimed').delete().eq('crianca_id', Number(id)).eq('ano', ano).eq('mes', mes);
    setSalvando('');
    if (error) { setErro(explicarErro('salvar a senha', error)); return; }
    setSalvas((atual) => {
      const n = { ...atual };
      if (senha) n[id] = senha.slice(0, 40); else delete n[id];
      return n;
    });
    setMsg(senha ? `Senha de ${nome} salva. A ficha Unimed deste período já está liberada.` : `Senha de ${nome} apagada. A ficha deste período voltou a ficar bloqueada.`);
  }

  const faltando = criancas.filter((c) => !salvas[String(c.id)]).length;
  const nomePer = periodos.find((x) => `${x.ano}-${x.mes}` === perSel)?.nome ?? '';

  return (
    <div className="space-y-4">
      <div className={`${cardCls} space-y-3`}>
        <div>
          <h2 className="text-lg font-bold text-gray-900">Senhas de autorização da Unimed</h2>
          <p className="text-sm text-gray-500">Todo mês, cadastre a senha de cada aprendente. Sem a senha, a ficha Unimed do período fica bloqueada para os profissionais.</p>
        </div>
        <div>
          <label htmlFor="sn-per" className={labelCls}>Período</label>
          <select id="sn-per" className={inputCls} value={perSel} onChange={(e) => setPerSel(e.target.value)}>
            {periodos.map((x) => <option key={`${x.ano}-${x.mes}`} value={`${x.ano}-${x.mes}`}>{x.nome}</option>)}
          </select>
        </div>
        {criancas.length > 0 && (
          <p className={`rounded-xl p-3 text-sm font-medium ${faltando ? 'bg-amber-50 text-amber-900 ring-1 ring-amber-200' : 'bg-green-50 text-green-800 ring-1 ring-green-200'}`}>
            {faltando ? `Faltam ${faltando} senha(s) em ${nomePer}.` : `Todas as senhas de ${nomePer} estão cadastradas.`}
          </p>
        )}
      </div>
      <AvisoErro texto={erro} onTentar={() => setTentativa((t) => t + 1)} />
      {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}
      <div className={cardCls}>
        {criancas.length === 0 && <p className="text-sm text-gray-600">Nenhuma aprendente cadastrada.</p>}
        {criancas.map((c) => {
          const id = String(c.id);
          const tem = !!salvas[id];
          const mudou = (campos[id] ?? '').trim() !== (salvas[id] ?? '');
          return (
            <div key={id} className={`flex flex-wrap items-center gap-2 border-t border-gray-100 py-3 first:border-0 ${tem ? '' : '-mx-2 rounded-xl bg-amber-50/70 px-2'}`}>
              <div className="min-w-[10rem] flex-1">
                <p className="font-semibold text-gray-900">{c.nome}</p>
                <p className={`text-xs ${tem ? 'text-green-700' : 'font-medium text-amber-800'}`}>{tem ? '✓ Ficha liberada' : 'Falta a senha'}</p>
              </div>
              <label htmlFor={`sn-${id}`} className="sr-only">Senha de {c.nome}</label>
              <input id={`sn-${id}`} maxLength={40} className={`${inputCls} !w-40`} value={campos[id] ?? ''} placeholder="Senha"
                onChange={(e) => setCampos({ ...campos, [id]: e.target.value })} />
              <button type="button" className={btnCls} disabled={!mudou || salvando === id} onClick={() => salvar(id, c.nome)}>
                {salvando === id ? 'Salvando…' : 'Salvar'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ====================== ATENDIMENTOS ====================== */
interface Linha {
  id: number;
  checkin_em: string;
  checkout_em: string | null;
  duracao_min: number | null;
  status: string;
  checkin_no_local: boolean | null;
  checkout_no_local: boolean | null;
  checkin_dist_m: number | null;
  checkout_dist_m: number | null;
  checkout_endereco?: string | null;
  plano?: string | null;
  atividade?: string | null;
  resumo: string | null;
  observacao_admin: string | null;
  checkin_foto: string | null;
  checkout_foto: string | null;
  aplicador_usuarios: { nome: string } | null;
  aplicador_criancas: { nome: string } | null;
  aplicador_locais: { descricao: string; status: string } | null;
}
interface Edicao {
  id: number;
  status: string;
  observacao: string;
  resumo: string;
  checkin_em: string;
  checkout_em: string;
  plano?: string;
}
interface Opcao { id: string | number; nome: string }

const POR_PAGINA = 10; // atendimentos por página
const SEL = '*, aplicador_usuarios(nome), aplicador_criancas(nome), aplicador_locais(descricao, status)';

function AbaAtendimentos({ leitura }: { leitura: boolean }) {
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(0);
  const [fAplicador, setFAplicador] = useState('');
  const [fCrianca, setFCrianca] = useState('');
  const [fDe, setFDe] = useState('');
  const [fAte, setFAte] = useState('');
  const [fStatus, setFStatus] = useState('');
  const [fEquipe, setFEquipe] = useState('');
  const [fTipo, setFTipo] = useState(''); // '', 'unimed', 'beehave' (Outro) ou 'sem'
  const [equipesF, setEquipesF] = useState<(EquipeLinha & { membros: string[] })[]>([]);
  const [aplicadores, setAplicadores] = useState<Opcao[]>([]);
  const [criancas, setCriancas] = useState<Opcao[]>([]);
  const [ed, setEd] = useState<Edicao | null>(null);
  const [fotos, setFotos] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [erroCarga, setErroCarga] = useState('');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    setErroCarga('');
    supabase.from('aplicador_usuarios').select('id, nome, papel')
      .in('papel', ['aplicador', 'supervisor', 'coordenador', 'psicologo']).order('nome')
      // Mostra o papel ao lado do nome, ex.: "Maria (Psicólogo)"
      .then(({ data, error }) => {
        if (error) setErroCarga(explicarErro('carregar a lista de profissionais do filtro', error));
        setAplicadores(((data ?? []) as { id: string; nome: string; papel: Papel }[])
          .map((x) => ({ id: x.id, nome: `${x.nome} (${NOME_PAPEL[x.papel]})` })));
      });
    supabase.from('aplicador_criancas').select('id, nome').order('nome')
      .then(({ data, error }) => {
        if (error) setErroCarga(explicarErro('carregar a lista de aprendentes do filtro', error));
        setCriancas((data ?? []) as Opcao[]);
      });
    // Equipes para o filtro (todos os integrantes de cada equipe)
    Promise.all([
      supabase.from('aplicador_equipes').select('id, nome, crianca_id, supervisor_id, coordenador_id').order('nome'),
      supabase.from('aplicador_equipe_aplicadores').select('equipe_id, aplicador_id'),
    ]).then(([e, m]) => {
      const f = e.error ?? m.error;
      if (f) setErroCarga(explicarErro('carregar as equipes do filtro', f));
      const mm = (m.data ?? []) as MembroLinha[];
      setEquipesF(((e.data ?? []) as EquipeLinha[]).map((x) => ({
        ...x,
        membros: [x.supervisor_id, ...(x.coordenador_id ? [x.coordenador_id] : []), ...mm.filter((y) => y.equipe_id === x.id).map((y) => y.aplicador_id)],
      })));
    });
  }, [tentativa]);

  const montar = useCallback(() => {
    let q = supabase.from('aplicador_atendimentos').select(SEL, { count: 'exact' });
    if (fAplicador) q = q.eq('aplicador_id', fAplicador);
    if (fCrianca) q = q.eq('crianca_id', fCrianca);
    if (fStatus) q = q.eq('status', fStatus);
    if (fTipo === 'sem') q = q.is('plano', null);
    else if (fTipo) q = q.eq('plano', fTipo);
    const eq = equipesF.find((x) => String(x.id) === fEquipe);
    if (eq) q = q.eq('crianca_id', eq.crianca_id).in('aplicador_id', eq.membros);
    if (fDe) q = q.gte('checkin_em', new Date(fDe + 'T00:00:00').toISOString());
    if (fAte) q = q.lte('checkin_em', new Date(fAte + 'T23:59:59').toISOString());
    return q.order('checkin_em', { ascending: false });
  }, [fAplicador, fCrianca, fStatus, fDe, fAte, fEquipe, fTipo, equipesF]);

  const carregar = useCallback(async () => {
    const { data, count, error } = await montar().range(pagina * POR_PAGINA, pagina * POR_PAGINA + POR_PAGINA - 1);
    if (error) { setErroCarga(explicarErro('carregar os atendimentos', error)); return; }
    setLinhas((data ?? []) as unknown as Linha[]);
    setTotal(count ?? 0);
  }, [montar, pagina]);

  useEffect(() => { carregar(); }, [carregar]);

  async function verFotos(l: Linha) {
    const urls: string[] = [];
    for (const caminho of [l.checkin_foto, l.checkout_foto]) {
      if (!caminho) continue;
      const { data, error } = await supabase.storage.from('aplicador-fotos').createSignedUrl(caminho, 300);
      if (error) { setMsg(explicarErro('abrir as fotos deste atendimento', error)); return; }
      if (data?.signedUrl) urls.push(data.signedUrl);
    }
    if (urls.length === 0) { setMsg('Este atendimento não tem fotos salvas.'); return; }
    setFotos(urls);
  }

  function abrirEdicao(l: Linha) {
    setEd({
      id: l.id, status: l.status, observacao: l.observacao_admin ?? '', resumo: l.resumo ?? '',
      checkin_em: paraInputLocal(l.checkin_em), checkout_em: paraInputLocal(l.checkout_em),
      ...('plano' in l ? { plano: l.plano ?? '' } : {}),
    });
  }

  async function salvarEdicao() {
    if (!ed) return;
    // Confere os horários antes de salvar
    const ini = ed.checkin_em ? new Date(ed.checkin_em) : null;
    const fimEd = ed.checkout_em ? new Date(ed.checkout_em) : null;
    if (!ini || isNaN(ini.getTime())) { setMsg('Preencha a data e a hora de chegada.'); return; }
    if (fimEd && isNaN(fimEd.getTime())) { setMsg('A data e a hora de saída estão incompletas.'); return; }
    if (fimEd && fimEd <= ini) { setMsg('A saída precisa ser depois da chegada. Confira os horários.'); return; }
    if (fimEd && fimEd.getTime() - ini.getTime() > 12 * 3600000) { setMsg('O atendimento ficaria com mais de 12 horas. Confira as datas de chegada e saída.'); return; }
    const dados = {
      status: ed.status,
      observacao_admin: ed.observacao || null,
      resumo: ed.resumo || null,
      checkin_em: ini.toISOString(),
      checkout_em: fimEd ? fimEd.toISOString() : null,
      ...(ed.plano ? { plano: ed.plano } : {}),
    };
    // Atualiza também a duração, para as listas e a planilha baterem com a ficha
    const duracao = fimEd ? Math.round((fimEd.getTime() - ini.getTime()) / 60000) : null;
    let { error } = await supabase.from('aplicador_atendimentos').update({ ...dados, duracao_min: duracao }).eq('id', ed.id);
    if (error && /duracao_min|generated|column/i.test(error.message)) {
      ({ error } = await supabase.from('aplicador_atendimentos').update(dados).eq('id', ed.id));
    }
    if (error) { setMsg(explicarErro('salvar a alteração', error)); return; }
    setMsg('Alteração salva (e registrada na auditoria).');
    setEd(null);
    carregar();
  }

  async function excluirAtendimento(l: Linha) {
    if (!(await confirmar('Excluir este atendimento? As fotos dele também serão apagadas. Esta ação não pode ser desfeita.', 'Excluir'))) return;
    setMsg('');
    for (const caminho of [l.checkin_foto, l.checkout_foto]) {
      if (!caminho) continue;
      const { error } = await supabase.storage.from('aplicador-fotos').remove([caminho]);
      if (error) { setMsg(explicarErro('apagar as fotos do atendimento', error)); return; }
    }
    const { error } = await supabase.from('aplicador_atendimentos').delete().eq('id', l.id);
    if (error) { setMsg(explicarErro('excluir o atendimento', error)); return; }
    setLinhas((atual) => atual.filter((x) => x.id !== l.id));
    setTotal((t) => Math.max(0, t - 1));
    setMsg('Atendimento excluído.');
  }

  async function exportarCsv() {
    const { data, error } = await montar().limit(2000);
    if (error) { setMsg(explicarErro('exportar a planilha', error)); return; }
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const cab = ['Data', 'Aplicador', 'Aprendente', 'Tipo', 'Local de início', 'Chegada', 'Saída', 'Duração (min)', 'Presença na chegada', 'Terminou em', 'Status', 'Atividade', 'Resumo'];
    const rows = ((data ?? []) as unknown as Linha[]).map((l) => [
      fmtDataHora(l.checkin_em).slice(0, 8), l.aplicador_usuarios?.nome, l.aplicador_criancas?.nome,
      l.plano === 'unimed' ? 'Plano Unimed' : l.plano === 'beehave' ? 'Outro' : 'Sem tipo',
      l.aplicador_locais?.descricao,
      fmtDataHora(l.checkin_em), fmtDataHora(l.checkout_em), l.duracao_min,
      l.checkin_no_local ? 'Sim' : 'Não',
      l.checkout_endereco || (l.checkout_no_local === false ? 'Outro local' : l.checkout_no_local ? 'Mesmo local' : '—'),
      l.status === 'finalizado' ? 'Validado' : l.status === 'revisar' ? 'Revisar' : l.status === 'em_andamento' ? 'Em andamento' : l.status,
      l.atividade ?? '', l.resumo,
    ].map(esc).join(';'));
    const csv = '\uFEFF' + [cab.map(esc).join(';'), ...rows].join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = fTipo === 'unimed' ? 'atendimentos_unimed.csv' : fTipo === 'beehave' ? 'atendimentos_outro.csv' : 'atendimentos.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    supabase.rpc('aplicador_registrar', { p_acao: 'exportou_csv', p_detalhe: { linhas: rows.length } });
  }

  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <div className="space-y-4">
      <div className={`${cardCls} grid gap-3 sm:grid-cols-2 lg:grid-cols-3`}>
        <div>
          <label className={labelCls} htmlFor="f-ap">Profissional</label>
          <select id="f-ap" className={inputCls} value={fAplicador} onChange={(e) => { setPagina(0); setFAplicador(e.target.value); }}>
            <option value="">Todos</option>
            {aplicadores.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="f-cr">Aprendente</label>
          <select id="f-cr" className={inputCls} value={fCrianca} onChange={(e) => { setPagina(0); setFCrianca(e.target.value); }}>
            <option value="">Todas</option>
            {criancas.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="f-de">De</label>
          <input id="f-de" type="date" className={inputCls} value={fDe} onChange={(e) => { setPagina(0); setFDe(e.target.value); }} />
        </div>
        <div>
          <label className={labelCls} htmlFor="f-ate">Até</label>
          <input id="f-ate" type="date" className={inputCls} value={fAte} onChange={(e) => { setPagina(0); setFAte(e.target.value); }} />
        </div>
        <div>
          <label className={labelCls} htmlFor="f-st">Status</label>
          <select id="f-st" className={inputCls} value={fStatus} onChange={(e) => { setPagina(0); setFStatus(e.target.value); }}>
            <option value="">Todos</option>
            <option value="finalizado">Validado</option>
            <option value="revisar">Revisar</option>
            <option value="em_andamento">Em andamento</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="f-tipo">Tipo</label>
          <select id="f-tipo" className={inputCls} value={fTipo} onChange={(e) => { setPagina(0); setFTipo(e.target.value); }}>
            <option value="">Todos</option>
            <option value="unimed">Plano Unimed</option>
            <option value="beehave">Outro</option>
            <option value="sem">Sem tipo (corrigir)</option>
          </select>
        </div>
        <div>
          <label className={labelCls} htmlFor="f-eq">Equipe</label>
          <select id="f-eq" className={inputCls} value={fEquipe} onChange={(e) => { setPagina(0); setFEquipe(e.target.value); }}>
            <option value="">Todas</option>
            {equipesF.map((x) => <option key={x.id} value={x.id}>{x.nome}</option>)}
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <p className="text-sm text-gray-600">{total} atendimento(s)</p>
        <button className={btnSecCls} onClick={exportarCsv}>Exportar CSV</button>
      </div>
      <AvisoErro texto={erroCarga} onTentar={() => { setTentativa((t) => t + 1); carregar(); }} />
      {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}

      {fotos.length > 0 && (
        <div className={cardCls}>
          <div className="mb-2 flex justify-between"><strong>Fotos</strong><button className={btnSecCls} onClick={() => setFotos([])}>Fechar</button></div>
          <div className="flex flex-wrap gap-3">
            {fotos.map((u) => <img key={u} src={u} alt="Foto do atendimento" className="h-56 rounded-lg" />)}
          </div>
          <p className="mt-2 text-xs text-gray-500">Os links das fotos expiram em 5 minutos.</p>
        </div>
      )}

      {linhas.map((l) => (
        <div key={l.id} className={`${cardCls} relative overflow-hidden`}>
          {/* Barra lateral com a cor do status */}
          <div className={`absolute inset-y-0 left-0 w-1.5 ${l.status === 'finalizado' ? 'bg-green-500' : l.status === 'revisar' ? 'bg-red-500' : 'bg-blue-500'}`} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-gray-900">{l.aplicador_criancas?.nome} · {l.aplicador_locais?.descricao}</strong>
            <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${l.status === 'finalizado' ? 'bg-green-100 text-green-800' : l.status === 'revisar' ? 'bg-red-100 text-red-800' : 'bg-blue-100 text-blue-800'}`}>
              {l.status === 'finalizado' ? 'Validado' : l.status === 'revisar' ? 'Revisar' : 'Em andamento'}
            </span>
          </div>
          <p className="text-sm text-gray-600">
            {l.aplicador_usuarios?.nome ?? 'Aplicador'} · {fmtDataHora(l.checkin_em)} até {fmtDataHora(l.checkout_em)}
            {l.duracao_min !== null && ` (${l.duracao_min} min)`}
          </p>
          <p className="text-xs text-gray-500">
            Chegada: {l.checkin_no_local ? 'no local' : 'fora do local'}{l.checkin_dist_m !== null && ` (${Math.round(l.checkin_dist_m)} m)`} ·
            Saída: {l.checkout_no_local === null ? '—' : l.checkout_no_local ? 'no local' : 'em outro local'}{l.checkout_dist_m !== null && ` (${Math.round(l.checkout_dist_m)} m do local de chegada)`}
          </p>
          {'plano' in l && !l.plano && (
            <p className="mt-1 mr-1 inline-block rounded-full bg-red-50 px-2.5 py-0.5 text-xs font-semibold text-red-800 ring-1 ring-red-200">Sem tipo (Unimed/Outro) — corrija em Editar</p>
          )}
          {l.plano && (
            <p className={`mt-1 mr-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${l.plano === 'unimed' ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}>
              {l.plano === 'unimed' ? 'Plano Unimed' : 'Outro'}
            </p>
          )}
          {l.atividade && <p className="mt-1 text-xs text-gray-600">Atividade: <strong>{l.atividade}</strong></p>}
          {(l.checkout_no_local === false || l.checkout_endereco) && (
            <p className="mt-1 inline-block rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-medium text-sky-800 ring-1 ring-sky-200">
              Começou em {l.aplicador_locais?.descricao ?? 'um local'} e terminou em {l.checkout_endereco || 'outro local'}
            </p>
          )}
          {l.aplicador_locais?.status === 'pendente' && (
            <p className="mt-1 text-xs font-semibold text-amber-800">Local novo aguardando sua aprovação (aba Locais pendentes).</p>
          )}
          {l.resumo && <p className="mt-2 text-sm text-gray-800">{l.resumo}</p>}
          {l.observacao_admin && <p className="mt-1 text-sm italic text-gray-500">Obs. admin: {l.observacao_admin}</p>}
          {!leitura && (
            <div className="mt-3 flex gap-2">
              <button className={btnSecCls} onClick={() => verFotos(l)}>Ver fotos</button>
              <button className={btnSecCls} onClick={() => abrirEdicao(l)}>Editar</button>
              <button className={btnSecCls} onClick={() => excluirAtendimento(l)}>Excluir</button>
            </div>
          )}
          {ed && ed.id === l.id && (
            <div className="mt-3 space-y-3 rounded-xl bg-gray-50 p-3">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className={labelCls} htmlFor="e-st">Status</label>
                  <select id="e-st" className={inputCls} value={ed.status} onChange={(e) => setEd({ ...ed, status: e.target.value })}>
                    <option value="finalizado">Validado</option>
                    <option value="revisar">Revisar</option>
                    <option value="em_andamento">Em andamento</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls} htmlFor="e-in">Chegada</label>
                  <input id="e-in" type="datetime-local" className={inputCls} value={ed.checkin_em} onChange={(e) => setEd({ ...ed, checkin_em: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls} htmlFor="e-out">Saída</label>
                  <input id="e-out" type="datetime-local" className={inputCls} value={ed.checkout_em} onChange={(e) => setEd({ ...ed, checkout_em: e.target.value })} />
                </div>
              </div>
              {ed.plano !== undefined && (
                <div>
                  <label className={labelCls} htmlFor="e-plano">Tipo do atendimento</label>
                  <select id="e-plano" className={inputCls} value={ed.plano} onChange={(e) => setEd({ ...ed, plano: e.target.value })}>
                    {!ed.plano && <option value="">Escolha…</option>}
                    <option value="unimed">Plano Unimed</option>
                    <option value="beehave">Outro</option>
                  </select>
                </div>
              )}
              <div>
                <label className={labelCls} htmlFor="e-res">Resumo (máx. 400)</label>
                <textarea id="e-res" rows={3} maxLength={400} className={inputCls} value={ed.resumo} onChange={(e) => setEd({ ...ed, resumo: e.target.value })} />
              </div>
              <div>
                <label className={labelCls} htmlFor="e-obs">Observação do administrador</label>
                <input id="e-obs" className={inputCls} value={ed.observacao} onChange={(e) => setEd({ ...ed, observacao: e.target.value })} />
              </div>
              <div className="flex gap-2">
                <button className={btnCls} onClick={salvarEdicao}>Salvar</button>
                <button className={btnSecCls} onClick={() => setEd(null)}>Cancelar</button>
              </div>
            </div>
          )}
        </div>
      ))}

      <div className="flex items-center justify-center gap-3">
        <button className={btnSecCls} disabled={pagina === 0} onClick={() => { setPagina(pagina - 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Anterior</button>
        <span className="text-sm text-gray-600">Página {pagina + 1} de {paginas}</span>
        <button className={btnSecCls} disabled={pagina + 1 >= paginas} onClick={() => { setPagina(pagina + 1); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Próxima</button>
      </div>
    </div>
  );
}

/* ====================== LOCAIS PENDENTES ====================== */
interface Pendente {
  id: number;
  descricao: string;
  endereco: string;
  latitude: number;
  longitude: number;
  raio_metros: number;
  precisao_m: number | null;
  sugerido_em: string | null;
  aplicador_criancas: { nome: string } | null;
  aplicador_usuarios: { nome: string } | null;
}
interface EdLocal { descricao: string; endereco: string; raio: string }

function AbaLocaisPendentes({ onMudou }: { onMudou: () => void }) {
  const [lista, setLista] = useState<Pendente[]>([]);
  const [eds, setEds] = useState<Record<number, EdLocal>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    const { data, error } = await supabase
      .from('aplicador_locais')
      .select('id, descricao, endereco, latitude, longitude, raio_metros, precisao_m, sugerido_em, aplicador_criancas(nome), aplicador_usuarios!sugerido_por(nome)')
      .eq('status', 'pendente')
      .order('sugerido_em', { ascending: true });
    if (error) { setMsg(explicarErro('carregar os locais pendentes', error)); return; }
    setLista((data ?? []) as unknown as Pendente[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  function campo(p: Pendente): EdLocal {
    return eds[p.id] ?? { descricao: p.descricao, endereco: p.endereco, raio: String(p.raio_metros) };
  }
  function mudar(p: Pendente, parte: Partial<EdLocal>) {
    setEds({ ...eds, [p.id]: { ...campo(p), ...parte } });
  }

  async function decidir(p: Pendente, aprovar: boolean) {
    if (!aprovar && !(await confirmar('Recusar este local? Os atendimentos feitos nele continuam marcados para revisão.', 'Recusar'))) return;
    setBusy(true);
    const c = campo(p);
    const { error } = await supabase.rpc('aplicador_aprovar_local', {
      p_local_id: p.id,
      p_aprovar: aprovar,
      p_descricao: aprovar ? c.descricao : null,
      p_endereco: aprovar ? c.endereco : null,
      p_raio: aprovar ? Number(c.raio) || null : null,
    });
    setBusy(false);
    if (error) { setMsg(explicarErro('concluir a análise do local', error)); return; }
    setMsg(aprovar ? 'Local aprovado. Os atendimentos feitos nele, com chegada e saída no ponto, passaram a Validado.' : 'Local recusado.');
    await carregar();
    onMudou();
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-gray-600">
        Locais enviados pelos aplicadores na primeira vez que chegaram. Confira no mapa e na selfie do atendimento antes de aprovar.
      </p>
      {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}
      {lista.length === 0 && <div className={`${cardCls} text-sm text-gray-500`}>Nenhum local aguardando aprovação.</div>}
      {lista.map((p) => {
        const c = campo(p);
        return (
          <div key={p.id} className={cardCls}>
            <p className="font-semibold text-gray-900">{p.aplicador_criancas?.nome}</p>
            <p className="text-sm text-gray-600">
              Enviado por {p.aplicador_usuarios?.nome ?? 'aplicador'} em {fmtDataHora(p.sugerido_em)}
              {p.precisao_m !== null && ` · precisão do GPS ${Math.round(p.precisao_m)} m`}
            </p>
            <p className="mt-1 text-sm">
              <a className="text-amber-700 underline" target="_blank" rel="noreferrer"
                href={`https://www.google.com/maps?q=${p.latitude},${p.longitude}`}>
                Ver no mapa ({p.latitude.toFixed(5)}, {p.longitude.toFixed(5)})
              </a>
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <div>
                <label className={labelCls} htmlFor={`pd-${p.id}`}>Descrição</label>
                <input id={`pd-${p.id}`} className={inputCls} value={c.descricao} onChange={(e) => mudar(p, { descricao: e.target.value })} />
              </div>
              <div>
                <label className={labelCls} htmlFor={`pe-${p.id}`}>Endereço</label>
                <input id={`pe-${p.id}`} className={inputCls} value={c.endereco} onChange={(e) => mudar(p, { endereco: e.target.value })} />
              </div>
              <div>
                <label className={labelCls} htmlFor={`pr-${p.id}`}>Raio (metros)</label>
                <input id={`pr-${p.id}`} type="number" min={20} max={2000} className={inputCls} value={c.raio} onChange={(e) => mudar(p, { raio: e.target.value })} />
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              <button className={btnCls} disabled={busy} onClick={() => decidir(p, true)}>Aprovar</button>
              <button className={btnSecCls} disabled={busy} onClick={() => decidir(p, false)}>Recusar</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ====================== APLICADORES ====================== */
interface Usuario { id: string; nome: string; email: string | null; papel: Papel; ativo: boolean }

function AbaAplicadores({ meuId }: { meuId: string }) {
  const [lista, setLista] = useState<Usuario[]>([]);
  const [email, setEmail] = useState('');
  const [nome, setNome] = useState('');
  const [papel, setPapel] = useState<Papel>('aplicador');
  const [senha, setSenha] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState('');
  // Redefinir senha: qual pessoa está com o campo aberto e a senha nova digitada
  const [senhaDe, setSenhaDe] = useState<string | null>(null);
  const [senhaNova, setSenhaNova] = useState('');
  const [trocando, setTrocando] = useState(false);

  async function redefinirSenha(u: Usuario) {
    setMsg('');
    if (senhaNova.length < 6) { setMsg('A senha nova precisa ter pelo menos 6 caracteres.'); return; }
    setTrocando(true);
    let { error } = await supabase.rpc('aplicador_admin_redefinir_senha', { p_usuario: u.id, p_senha: senhaNova });
    // Banco sem a função: tenta pela função do servidor (se estiver publicada)
    if (error && /could not find the function|schema cache/i.test(error.message)) {
      const r = await supabase.functions.invoke('admin-redefinir-senha', { body: { usuario_id: u.id, senha: senhaNova } });
      const d = r.data as { ok?: boolean; erro?: string } | null;
      error = r.error ?? (d?.ok ? null : ({ message: d?.erro ?? 'erro' } as typeof error));
    }
    setTrocando(false);
    if (error) { setMsg(explicarErro(`redefinir a senha de ${u.nome}`, error)); return; }
    setMsg(`Senha de ${u.nome} redefinida. Passe a senha nova para a pessoa e peça para ela entrar com ela.`);
    setSenhaDe(null); setSenhaNova('');
  }

  const [erroCarga, setErroCarga] = useState('');

  const carregar = useCallback(async () => {
    setErroCarga('');
    const { data, error } = await supabase.from('aplicador_usuarios').select('*').order('nome');
    if (error) setErroCarga(explicarErro('carregar a lista de pessoas com acesso', error));
    setLista((data ?? []) as Usuario[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function vincular(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    const emailLimpo = email.trim().toLowerCase();
    if (senha) {
      // Cria a conta (e-mail e senha) direto pelo painel, via função segura no Supabase
      if (senha.length < 6) { setMsg('A senha precisa ter pelo menos 6 caracteres.'); return; }
      setEnviando(true);
      const { data, error } = await supabase.functions.invoke('admin-criar-usuario', {
        body: { email: emailLimpo, senha, nome: nome.trim(), papel },
      });
      setEnviando(false);
      const r = data as { ok?: boolean; erro?: string } | null;
      if (error || !r?.ok) {
        setMsg(r?.erro ? explicarErro('criar o usuário', { message: r.erro }) : error ? explicarErro('criar o usuário', error) : 'Não foi possível criar o usuário. Tente de novo.');
        return;
      }
      setMsg(`Usuário criado. ${nome.trim().split(' ')[0]} já pode entrar com esse e-mail e a senha informada.`);
    } else {
      // Sem senha: só libera o acesso de uma conta que já existe
      const { error } = await supabase.rpc('aplicador_admin_vincular', { p_email: emailLimpo, p_nome: nome, p_papel: papel });
      if (error) { setMsg(explicarErro('liberar o acesso', error)); return; }
      setMsg('Acesso liberado.');
    }
    setEmail(''); setNome(''); setSenha(''); carregar();
  }

  async function atualizar(id: string, campos: Partial<Pick<Usuario, 'papel' | 'ativo'>>) {
    setMsg('');
    // .select() devolve a linha alterada: se vier vazio, o banco recusou em silêncio
    const { data, error } = await supabase.from('aplicador_usuarios').update(campos).eq('id', id).select('id, nome, papel, ativo');
    const nome = lista.find((u) => u.id === id)?.nome ?? 'a pessoa';
    if (error) {
      setMsg(explicarErro(`alterar ${nome}`, error));
    } else if (!data || data.length === 0) {
      setMsg(`A alteração de ${nome} não foi salva: o banco não permitiu. Me mande esta mensagem para eu verificar.`);
    } else if (campos.papel) {
      setMsg(`${nome} agora é ${NOME_PAPEL[campos.papel]}. Peça para a pessoa sair do app e entrar de novo para ver a mudança.`);
    } else if (campos.ativo !== undefined) {
      setMsg(`${nome} agora está ${campos.ativo ? 'ativo(a)' : 'inativo(a)'}.`);
    }
    carregar();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={vincular} className={`${cardCls} space-y-3`}>
        <h2 className="text-lg font-bold text-gray-900">Liberar acesso</h2>
        <p className="text-sm text-gray-600">
          Preencha nome, e-mail, senha e papel para criar a conta. A pessoa já pode entrar com esse e-mail e senha. Se a conta já existir, deixe a senha em branco para só liberar o acesso.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="v-nome">Nome</label>
            <input id="v-nome" required className={inputCls} value={nome} onChange={(e) => setNome(e.target.value)} /></div>
          <div><label className={labelCls} htmlFor="v-email">E-mail</label>
            <input id="v-email" type="email" required className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label className={labelCls} htmlFor="v-senha">Senha inicial</label>
            <input id="v-senha" type="text" autoComplete="new-password" minLength={6} className={inputCls} value={senha}
              onChange={(e) => setSenha(e.target.value)} placeholder="mínimo 6 caracteres" /></div>
          <div><label className={labelCls} htmlFor="v-papel">Papel</label>
            <select id="v-papel" className={inputCls} value={papel} onChange={(e) => setPapel(e.target.value as Papel)}>
              <option value="aplicador">Aplicador</option><option value="supervisor">Supervisor</option><option value="coordenador">Coordenador</option><option value="psicologo">Psicólogo</option><option value="admin">Administrador</option>
            </select></div>
        </div>
        <button type="submit" className={btnCls} disabled={enviando}>{enviando ? 'Criando…' : 'Liberar acesso'}</button>
        {msg && <p role="status" className="text-sm text-amber-900">{msg}</p>}
      </form>

      <div className={cardCls}>
        <h2 className="mb-2 text-lg font-bold text-gray-900">Pessoas com acesso</h2>
        <AvisoErro texto={erroCarga} onTentar={carregar} />
        {msg && <p role="status" className="mb-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}
        {lista.map((u) => (
          <div key={u.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 py-3 first:border-0">
            <div>
              <p className="font-semibold text-gray-900">{u.nome}</p>
              <p className="text-xs text-gray-500">{u.email}</p>
            </div>
            <div className="flex items-center gap-3">
              <select aria-label={`Papel de ${u.nome}`} className={inputCls + ' !w-auto'} value={u.papel} disabled={u.id === meuId}
                onChange={(e) => atualizar(u.id, { papel: e.target.value as Papel })}>
                <option value="aplicador">Aplicador</option><option value="supervisor">Supervisor</option><option value="coordenador">Coordenador</option><option value="psicologo">Psicólogo</option><option value="admin">Administrador</option>
              </select>
              <label className="flex items-center gap-1 text-sm text-gray-700">
                <input type="checkbox" checked={u.ativo} disabled={u.id === meuId} onChange={(e) => atualizar(u.id, { ativo: e.target.checked })} /> Ativo
              </label>
              {senhaDe !== u.id && (
                <button type="button" className={btnSecCls} onClick={() => { setSenhaDe(u.id); setSenhaNova(''); setMsg(''); }}>Redefinir senha</button>
              )}
            </div>
            {senhaDe === u.id && (
              <div className="flex w-full flex-wrap items-end gap-2 rounded-xl bg-amber-50 p-3 ring-1 ring-amber-200">
                <div className="min-w-[12rem] flex-1">
                  <label htmlFor={`sn-nova-${u.id}`} className="mb-1 block text-xs font-semibold text-gray-800">Senha nova de {u.nome.split(' ')[0]} (mín. 6)</label>
                  <input id={`sn-nova-${u.id}`} type="text" autoComplete="new-password" maxLength={72} className={inputCls}
                    value={senhaNova} onChange={(e) => setSenhaNova(e.target.value)} placeholder="Digite a senha nova" />
                </div>
                <button type="button" className={btnCls} disabled={trocando || senhaNova.length < 6} onClick={() => redefinirSenha(u)}>
                  {trocando ? 'Salvando…' : 'Salvar senha'}
                </button>
                <button type="button" className={btnSecCls} onClick={() => { setSenhaDe(null); setSenhaNova(''); }}>Cancelar</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ====================== CRIANÇAS E LOCAIS ====================== */
interface Crianca { id: number; nome: string; medico_id: string | null }
interface LocalLinha { id: number; crianca_id: number; descricao: string; endereco: string; latitude: number; longitude: number; raio_metros: number; status: string }

function AbaCriancas() {
  const [criancas, setCriancas] = useState<Crianca[]>([]);
  const [locais, setLocais] = useState<LocalLinha[]>([]);
  const [medicos, setMedicos] = useState<Opcao[]>([]);
  const [nome, setNome] = useState('');
  const [medico, setMedico] = useState('');
  const [lCrianca, setLCrianca] = useState('');
  const [lDesc, setLDesc] = useState('');
  const [lEnd, setLEnd] = useState('');
  const [lLat, setLLat] = useState('');
  const [lLng, setLLng] = useState('');
  const [lRaio, setLRaio] = useState('200');
  const [raios, setRaios] = useState<Record<number, string>>({});
  const [erroCarga, setErroCarga] = useState('');
  const [msg, setMsg] = useState('');

  const carregar = useCallback(async () => {
    const [c, l, m] = await Promise.all([
      supabase.from('aplicador_criancas').select('id, nome, medico_id').order('nome'),
      supabase.from('aplicador_locais').select('*').order('descricao'),
      supabase.from('aplicador_usuarios').select('id, nome').in('papel', ['supervisor','coordenador','psicologo']).order('nome'),
    ]);
    const falha = c.error ?? l.error ?? m.error;
    setErroCarga(falha ? explicarErro('carregar as aprendentes e os locais', falha) : '');
    setCriancas((c.data ?? []) as Crianca[]);
    setLocais((l.data ?? []) as LocalLinha[]);
    setMedicos((m.data ?? []) as Opcao[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function addCrianca(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('aplicador_criancas').insert({ nome: nome.trim(), medico_id: medico || null });
    setMsg(error ? explicarErro('cadastrar a aprendente', error) : 'Aprendente cadastrada.');
    if (!error) { setNome(''); setMedico(''); carregar(); }
  }

  async function usarMinhaLocalizacao() {
    try {
      const p = await obterPosicao();
      setLLat(p.lat.toFixed(6));
      setLLng(p.lng.toFixed(6));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Erro ao obter a localização.');
    }
  }

  async function addLocal(e: FormEvent) {
    e.preventDefault();
    const lat = Number(lLat.replace(',', '.'));
    const lng = Number(lLng.replace(',', '.'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) { setMsg('Latitude e longitude inválidas.'); return; }
    const { error } = await supabase.from('aplicador_locais').insert({
      crianca_id: Number(lCrianca), descricao: lDesc.trim(), endereco: lEnd.trim(),
      latitude: lat, longitude: lng, raio_metros: Number(lRaio) || 200,
    });
    setMsg(error ? explicarErro('cadastrar o local', error) : 'Local cadastrado.');
    if (!error) { setLDesc(''); setLEnd(''); setLLat(''); setLLng(''); carregar(); }
  }

  async function salvarRaio(l: LocalLinha) {
    const r = Number(raios[l.id] ?? l.raio_metros);
    if (!Number.isFinite(r) || r < 20 || r > 2000) { setMsg('O raio deve ficar entre 20 e 2000 metros.'); return; }
    const { error } = await supabase.from('aplicador_locais').update({ raio_metros: Math.round(r) }).eq('id', l.id);
    setMsg(error ? explicarErro('salvar o raio', error) : 'Raio atualizado.');
    carregar();
  }

  async function removerCrianca(c: Crianca) {
    if (!(await confirmar(`Remover a aprendente ${c.nome}? As atribuições, equipes e locais dela também serão apagados. Esta ação não pode ser desfeita.`, 'Remover'))) return;
    // Tudo de uma vez no banco: se a aprendente tiver atendimentos, nada é apagado
    const { error } = await supabase.rpc('aplicador_remover_crianca', { p_crianca_id: c.id });
    if (error) { setMsg(error.message.includes('atendimento') ? error.message : explicarErro('remover a aprendente', error)); return; }
    setMsg(`Aprendente ${c.nome} removida.`);
    carregar();
  }

  async function removerLocal(id: number) {
    if (!(await confirmar('Remover este local?', 'Remover'))) return;
    const { error } = await supabase.from('aplicador_locais').delete().eq('id', id);
    setMsg(error ? 'Não foi possível remover (já existem atendimentos neste local).' : 'Local removido.');
    carregar();
  }

  return (
    <div className="space-y-4">
      <AvisoErro texto={erroCarga} onTentar={carregar} />
      {msg && <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}

      <form onSubmit={addCrianca} className={`${cardCls} space-y-3`}>
        <h2 className="text-lg font-bold text-gray-900">Nova Aprendente</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="c-nome">Nome (ou iniciais)</label>
            <input id="c-nome" required className={inputCls} value={nome} onChange={(e) => setNome(e.target.value)} /></div>
          <div><label className={labelCls} htmlFor="c-med">Supervisor responsável (opcional)</label>
            <select id="c-med" className={inputCls} value={medico} onChange={(e) => setMedico(e.target.value)}>
              <option value="">—</option>
              {medicos.map((m) => <option key={m.id} value={m.id}>{m.nome}</option>)}
            </select></div>
        </div>
        <button type="submit" className={btnCls}>Cadastrar aprendente</button>
      </form>

      <div className={cardCls}>
        <h2 className="mb-2 text-lg font-bold text-gray-900">Aprendentes e locais</h2>
        {criancas.length === 0 && <p className="text-sm text-gray-500">Nenhuma aprendente cadastrada.</p>}
        {criancas.map((c) => (
          <div key={c.id} className="border-t border-gray-100 py-3 first:border-0">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-gray-900">{c.nome}</p>
              <button className="text-sm text-red-600 underline" onClick={() => removerCrianca(c)}>Remover aprendente</button>
            </div>
            {locais.filter((l) => l.crianca_id === c.id).map((l) => (
              <div key={l.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-600">
                <span>{l.descricao} · {l.endereco}{l.status !== 'aprovado' ? ` · ${l.status}` : ''}</span>
                <span className="flex items-center gap-2">
                  <label className="sr-only" htmlFor={`raio-${l.id}`}>Raio em metros</label>
                  <input id={`raio-${l.id}`} type="number" min={20} max={2000} className={inputCls + ' !w-24'}
                    value={raios[l.id] ?? String(l.raio_metros)} onChange={(e) => setRaios({ ...raios, [l.id]: e.target.value })} />
                  <span>m</span>
                  <button className={btnSecCls} onClick={() => salvarRaio(l)}>Salvar raio</button>
                  <button className="text-red-600 underline" onClick={() => removerLocal(l.id)}>Remover</button>
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <form onSubmit={addLocal} className={`${cardCls} space-y-3`}>
        <h2 className="text-lg font-bold text-gray-900">Novo local de atendimento</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="l-cr">Aprendente</label>
            <select id="l-cr" required className={inputCls} value={lCrianca} onChange={(e) => setLCrianca(e.target.value)}>
              <option value="">Selecione</option>
              {criancas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select></div>
          <div><label className={labelCls} htmlFor="l-desc">Descrição (Casa, Colégio X…)</label>
            <input id="l-desc" required className={inputCls} value={lDesc} onChange={(e) => setLDesc(e.target.value)} /></div>
          <div className="sm:col-span-2"><label className={labelCls} htmlFor="l-end">Endereço</label>
            <input id="l-end" required className={inputCls} value={lEnd} onChange={(e) => setLEnd(e.target.value)} /></div>
          <div><label className={labelCls} htmlFor="l-lat">Latitude</label>
            <input id="l-lat" required className={inputCls} value={lLat} onChange={(e) => setLLat(e.target.value)} placeholder="-9.389100" /></div>
          <div><label className={labelCls} htmlFor="l-lng">Longitude</label>
            <input id="l-lng" required className={inputCls} value={lLng} onChange={(e) => setLLng(e.target.value)} placeholder="-40.502700" /></div>
          <div><label className={labelCls} htmlFor="l-raio">Raio de tolerância (metros)</label>
            <input id="l-raio" type="number" min={50} className={inputCls} value={lRaio} onChange={(e) => setLRaio(e.target.value)} /></div>
        </div>
        <p className="text-xs text-gray-500">
          Dica: no Google Maps, clique com o botão direito no local e copie as coordenadas. Ou, estando no local, use o botão abaixo.
        </p>
        <div className="flex gap-2">
          <button type="button" className={btnSecCls} onClick={usarMinhaLocalizacao}>Usar minha localização atual</button>
          <button type="submit" className={btnCls}>Cadastrar local</button>
        </div>
      </form>

    </div>
  );
}

/* ====================== EQUIPES ====================== */
interface EquipeLinha { id: number; nome: string; crianca_id: number; supervisor_id: string; coordenador_id: string | null }
interface MembroLinha { equipe_id: number; aplicador_id: string }
interface UsuarioCurto { id: string; nome: string; papel: Papel; ativo: boolean }

function AbaEquipes() {
  const [equipes, setEquipes] = useState<EquipeLinha[]>([]);
  const [membros, setMembros] = useState<MembroLinha[]>([]);
  const [usuarios, setUsuarios] = useState<UsuarioCurto[]>([]);
  const [criancas, setCriancas] = useState<Opcao[]>([]);
  const [nome, setNome] = useState('');
  const [crianca, setCrianca] = useState('');
  const [sup, setSup] = useState('');
  const [coord, setCoord] = useState('');
  const [aps, setAps] = useState<string[]>([]);
  const [addAp, setAddAp] = useState<Record<number, string>>({});
  const [erroCarga, setErroCarga] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const carregar = useCallback(async () => {
    const [e, m, u, c] = await Promise.all([
      supabase.from('aplicador_equipes').select('id, nome, crianca_id, supervisor_id, coordenador_id').order('nome'),
      supabase.from('aplicador_equipe_aplicadores').select('equipe_id, aplicador_id'),
      supabase.from('aplicador_usuarios').select('id, nome, papel, ativo').order('nome'),
      supabase.from('aplicador_criancas').select('id, nome').order('nome'),
    ]);
    const falha = [e, m, u, c].find((r) => r.error);
    setErroCarga(falha?.error ? explicarErro('carregar as equipes', falha.error) : '');
    setEquipes((e.data ?? []) as EquipeLinha[]);
    setMembros((m.data ?? []) as MembroLinha[]);
    setUsuarios((u.data ?? []) as UsuarioCurto[]);
    setCriancas((c.data ?? []) as Opcao[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const nomeDe = (id: string | null) => usuarios.find((x) => x.id === id)?.nome ?? '—';
  const ativosDo = (papel: Papel) => usuarios.filter((x) => x.papel === papel && x.ativo);

  async function criar(e: FormEvent) {
    e.preventDefault();
    setMsg('');
    if (nome.trim().length < 2) { setMsg('Dê um nome para a equipe.'); return; }
    if (!crianca || !sup) { setMsg('Escolha a aprendente e o supervisor.'); return; }
    if (aps.length === 0) { setMsg('Escolha pelo menos um aplicador.'); return; }
    setBusy(true);
    // Cria a equipe e os aplicadores de uma vez só; todos recebem a atribuição da aprendente
    const { error } = await supabase.rpc('aplicador_criar_equipe', {
      p_nome: nome.trim(), p_crianca_id: Number(crianca), p_supervisor_id: sup,
      p_coordenador_id: coord || null, p_aplicadores: aps,
    });
    if (error) { setBusy(false); setMsg(explicarErro('criar a equipe', error)); return; }
    setBusy(false);
    setMsg(`Equipe "${nome.trim()}" criada. A aprendente já foi atribuída a todos da equipe.`);
    setNome(''); setCrianca(''); setSup(''); setCoord(''); setAps([]);
    carregar();
  }

  async function removerEquipe(eq: EquipeLinha) {
    if (!(await confirmar(`Remover a equipe "${eq.nome}"? Os atendimentos não são apagados. As pessoas da equipe perdem a atribuição desta aprendente, a não ser que estejam em outra equipe dela.`, 'Remover'))) return;
    const { error } = await supabase.from('aplicador_equipes').delete().eq('id', eq.id);
    setMsg(error ? explicarErro('remover a equipe', error) : 'Equipe removida.');
    carregar();
  }

  async function incluirAplicador(eq: EquipeLinha) {
    const id = addAp[eq.id];
    if (!id) return;
    const { error } = await supabase.from('aplicador_equipe_aplicadores').insert({ equipe_id: eq.id, aplicador_id: id });
    setMsg(error ? explicarErro('incluir o aplicador na equipe', error) : 'Aplicador incluído na equipe.');
    setAddAp({ ...addAp, [eq.id]: '' });
    carregar();
  }

  async function tirarAplicador(eq: EquipeLinha, aplicadorId: string) {
    const doTime = membros.filter((m) => m.equipe_id === eq.id);
    if (doTime.length <= 1) { setMsg('A equipe precisa de pelo menos um aplicador.'); return; }
    const { error } = await supabase.from('aplicador_equipe_aplicadores').delete().eq('equipe_id', eq.id).eq('aplicador_id', aplicadorId);
    setMsg(error ? explicarErro('tirar o aplicador da equipe', error) : 'Aplicador retirado da equipe.');
    carregar();
  }

  return (
    <div className="space-y-4">
      <AvisoErro texto={erroCarga} onTentar={carregar} />
      {msg && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}

      <form onSubmit={criar} className={`${cardCls} space-y-4`}>
        <div>
          <h2 className="text-lg font-bold text-gray-900">Nova equipe</h2>
          <p className="text-sm text-gray-500">Cada equipe cuida de uma aprendente. O supervisor vê os resumos do coordenador e dos aplicadores; o coordenador vê os dos aplicadores. Todos da equipe recebem a atribuição da aprendente automaticamente.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="eq-nome">Nome da equipe</label>
            <input id="eq-nome" className={inputCls} maxLength={80} value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Caso Ana – manhã" /></div>
          <div><label className={labelCls} htmlFor="eq-cr">Aprendente</label>
            <select id="eq-cr" className={inputCls} value={crianca} onChange={(e) => setCrianca(e.target.value)}>
              <option value="">Selecione</option>
              {criancas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select></div>
          <div><label className={labelCls} htmlFor="eq-sup">Supervisor</label>
            <select id="eq-sup" className={inputCls} value={sup} onChange={(e) => setSup(e.target.value)}>
              <option value="">Selecione</option>
              {ativosDo('supervisor').map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
            </select></div>
          <div><label className={labelCls} htmlFor="eq-coord">Coordenador</label>
            <select id="eq-coord" className={inputCls} value={coord} onChange={(e) => setCoord(e.target.value)}>
              <option value="">Sem coordenador</option>
              {ativosDo('coordenador').map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
            </select></div>
        </div>
        <fieldset>
          <legend className={labelCls}>Aplicadores (um ou mais)</legend>
          {ativosDo('aplicador').length === 0 && <p className="text-sm text-gray-500">Nenhum aplicador ativo cadastrado.</p>}

          {/* Um campo só: escolher um nome adiciona como etiqueta; o × tira */}
          {ativosDo('aplicador').length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {aps.map((id) => (
                <span key={id} className="inline-flex items-center gap-1 rounded-full bg-gray-900 px-3 py-1.5 text-sm text-white">
                  {nomeDe(id)}
                  <button type="button" className="ml-1 text-white/70 hover:text-white" aria-label={`Tirar ${nomeDe(id)}`}
                    onClick={() => setAps(aps.filter((x) => x !== id))}>×</button>
                </span>
              ))}
              {ativosDo('aplicador').some((u) => !aps.includes(u.id)) && (
                <select aria-label="Adicionar aplicador" className={inputCls + ' !w-auto min-w-[12rem]'} value=""
                  onChange={(e) => { if (e.target.value) setAps([...aps, e.target.value]); }}>
                  <option value="">{aps.length === 0 ? 'Escolher aplicador…' : '+ Adicionar outro'}</option>
                  {ativosDo('aplicador').filter((u) => !aps.includes(u.id)).map((u) => (
                    <option key={u.id} value={u.id}>{u.nome}</option>
                  ))}
                </select>
              )}
            </div>
          )}
        </fieldset>
        <button type="submit" className={btnCls} disabled={busy}>{busy ? 'Criando…' : 'Criar equipe'}</button>
      </form>

      <div className={cardCls}>
        <h2 className="mb-2 text-lg font-bold text-gray-900">Equipes</h2>
        {equipes.length === 0 && <p className="text-sm text-gray-500">Nenhuma equipe criada ainda.</p>}
        {equipes.map((eq) => {
          const doTime = membros.filter((m) => m.equipe_id === eq.id);
          const livres = ativosDo('aplicador').filter((u) => !doTime.some((m) => m.aplicador_id === u.id));
          return (
            <div key={eq.id} className="border-t border-gray-100 py-4 first:border-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-semibold text-gray-900">{eq.nome} <span className="font-normal text-gray-500">· {criancas.find((c) => Number(c.id) === eq.crianca_id)?.nome ?? 'Aprendente'}</span></p>
                <button className="text-sm text-red-600 underline" onClick={() => removerEquipe(eq)}>Remover equipe</button>
              </div>
              <p className="mt-1 text-sm text-gray-600">Supervisor: {nomeDe(eq.supervisor_id)} · Coordenador: {eq.coordenador_id ? nomeDe(eq.coordenador_id) : 'nenhum'}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {doTime.map((m) => (
                  <span key={m.aplicador_id} className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-sm text-gray-800 ring-1 ring-amber-200">
                    {nomeDe(m.aplicador_id)}
                    <button type="button" className="ml-1 text-gray-500 hover:text-red-600" aria-label={`Tirar ${nomeDe(m.aplicador_id)} da equipe`}
                      onClick={() => tirarAplicador(eq, m.aplicador_id)}>×</button>
                  </span>
                ))}
                {livres.length > 0 && (
                  <span className="inline-flex items-center gap-2">
                    <select aria-label="Incluir aplicador" className={inputCls + ' !w-auto !py-1.5'} value={addAp[eq.id] ?? ''}
                      onChange={(e) => setAddAp({ ...addAp, [eq.id]: e.target.value })}>
                      <option value="">+ aplicador</option>
                      {livres.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
                    </select>
                    {addAp[eq.id] && <button type="button" className={btnSecCls + ' !py-1.5'} onClick={() => incluirAplicador(eq)}>Incluir</button>}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ====================== ATRIBUIÇÕES ====================== */
interface Atr {
  aplicador_id: string;
  crianca_id: number;
  aplicador_usuarios: { nome: string } | null;
  aplicador_criancas: { nome: string } | null;
}

function AbaAtribuicoes() {
  const [lista, setLista] = useState<Atr[]>([]);
  const [aplicadores, setAplicadores] = useState<Opcao[]>([]);
  const [criancas, setCriancas] = useState<Opcao[]>([]);
  const [ap, setAp] = useState('');
  const [cr, setCr] = useState('');
  const [erroCarga, setErroCarga] = useState('');
  const [msg, setMsg] = useState('');

  const carregar = useCallback(async () => {
    const [a, u, c] = await Promise.all([
      supabase.from('aplicador_atribuicoes').select('aplicador_id, crianca_id, aplicador_usuarios(nome), aplicador_criancas(nome)'),
      supabase.from('aplicador_usuarios').select('id, nome, papel')
        .in('papel', ['aplicador', 'supervisor', 'coordenador', 'psicologo'])
        .eq('ativo', true).order('nome'),
      supabase.from('aplicador_criancas').select('id, nome').order('nome'),
    ]);
    const falha = a.error ?? u.error ?? c.error;
    setErroCarga(falha ? explicarErro('carregar as atribuições', falha) : '');
    setLista((a.data ?? []) as unknown as Atr[]);
    // Mostra o papel ao lado do nome, ex.: "Maria (Psicólogo)"
    setAplicadores(((u.data ?? []) as { id: string; nome: string; papel: Papel }[])
      .map((x) => ({ id: x.id, nome: `${x.nome} (${NOME_PAPEL[x.papel]})` })));
    setCriancas((c.data ?? []) as Opcao[]);
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  async function adicionar(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase.from('aplicador_atribuicoes').insert({ aplicador_id: ap, crianca_id: Number(cr) });
    setMsg(error ? 'Essa atribuição já existe ou não pôde ser criada.' : 'Atribuição criada.');
    if (!error) carregar();
  }

  async function remover(a: Atr) {
    // Quem está numa equipe desta aprendente recebe a atribuição pela equipe
    const { data: eqs } = await supabase.from('aplicador_equipes').select('id, nome, supervisor_id, coordenador_id').eq('crianca_id', a.crianca_id);
    const lista = (eqs ?? []) as { id: number; nome: string; supervisor_id: string; coordenador_id: string | null }[];
    let naEquipe = lista.find((e) => e.supervisor_id === a.aplicador_id || e.coordenador_id === a.aplicador_id);
    if (!naEquipe && lista.length > 0) {
      const { data: mem } = await supabase.from('aplicador_equipe_aplicadores').select('equipe_id')
        .eq('aplicador_id', a.aplicador_id).in('equipe_id', lista.map((e) => e.id));
      const m = (mem ?? []) as { equipe_id: number }[];
      if (m.length > 0) naEquipe = lista.find((e) => e.id === m[0].equipe_id);
    }
    if (naEquipe) {
      setMsg(`${a.aplicador_usuarios?.nome ?? 'Esta pessoa'} faz parte da equipe "${naEquipe.nome}" desta aprendente. Para tirar a atribuição, tire a pessoa da equipe na aba Equipes.`);
      return;
    }
    const { error } = await supabase.from('aplicador_atribuicoes').delete().eq('aplicador_id', a.aplicador_id).eq('crianca_id', a.crianca_id);
    setMsg(error ? explicarErro('remover a atribuição', error) : 'Atribuição removida.');
    carregar();
  }

  return (
    <div className="space-y-4">
      <form onSubmit={adicionar} className={`${cardCls} space-y-3`}>
        <h2 className="text-lg font-bold text-gray-900">Atribuir profissional a uma Aprendente</h2>
        <p className="text-sm text-gray-500">Quem entra numa equipe (aba Equipes) já recebe a atribuição automaticamente. Use esta tela só para quem atende fora de equipe.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><label className={labelCls} htmlFor="a-ap">Profissional</label>
            <select id="a-ap" required className={inputCls} value={ap} onChange={(e) => setAp(e.target.value)}>
              <option value="">Selecione</option>
              {aplicadores.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </select></div>
          <div><label className={labelCls} htmlFor="a-cr">Aprendente</label>
            <select id="a-cr" required className={inputCls} value={cr} onChange={(e) => setCr(e.target.value)}>
              <option value="">Selecione</option>
              {criancas.map((o) => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </select></div>
        </div>
        <button type="submit" className={btnCls}>Atribuir</button>
        {msg && <p role="status" className="text-sm text-amber-900">{msg}</p>}
      </form>

      <div className={cardCls}>
        <h2 className="mb-2 text-lg font-bold text-gray-900">Atribuições atuais</h2>
        <AvisoErro texto={erroCarga} onTentar={carregar} />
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
const NOME_PAPEL = { admin: 'Administrador', aplicador: 'Aplicador', supervisor: 'Supervisor', coordenador: 'Coordenador', psicologo: 'Psicólogo' } as const;

export default function AplicadorApp() {
  const [session, setSession] = useState<Session | null>(null);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erroPerfil, setErroPerfil] = useState('');
  const [tentativaPerfil, setTentativaPerfil] = useState(0);
  // Aceite do termo: guardado só neste aparelho (sem banco de dados)
  const [termoOk, setTermoOk] = useState(true);
  useEffect(() => { if (perfil) setTermoOk(termoAceito(perfil.id)); }, [perfil]);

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
      .then(({ data, error }) => {
        if (!ativo) return;
        setErroPerfil(error ? explicarErro('carregar o seu perfil', error) : '');
        setPerfil((data as Perfil | null) ?? null);
        setCarregando(false);
      });
    return () => {
      ativo = false;
    };
  }, [uid, tentativaPerfil]);

  let conteudo;
  if (!supabaseConfigurado) {
    conteudo = (
      <div className={`${cardCls} mx-auto max-w-md text-sm text-gray-700`}>
        A área do aplicador ainda não está configurada (faltam as variáveis VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY).
      </div>
    );
  } else if (carregando) {
    conteudo = (
      <div className="flex flex-col items-center gap-3 py-16 text-gray-500">
        <img src={ICONE_ABELHA} alt="" aria-hidden="true" className="bh-voo h-16 w-16" />
        <p className="text-sm">Carregando…</p>
      </div>
    );
  } else if (!session) {
    conteudo = <AplicadorLogin />;
  } else if (erroPerfil) {
    // Falha de conexão não é o mesmo que "acesso não liberado"
    conteudo = (
      <div className={`${cardCls} bh-entrar mx-auto max-w-md space-y-4 text-center`}>
        <img src={ICONE_ABELHA} alt="" aria-hidden="true" className="mx-auto h-16 w-16" />
        <AvisoErro texto={erroPerfil} onTentar={() => { setCarregando(true); setTentativaPerfil((t) => t + 1); }} />
        <button className={btnSecCls} onClick={() => supabase.auth.signOut()}>Sair</button>
      </div>
    );
  } else if (!perfil || !perfil.ativo) {
    conteudo = (
      <div className={`${cardCls} bh-entrar mx-auto max-w-md text-center`}>
        <img src={ICONE_ABELHA} alt="" aria-hidden="true" className="mx-auto mb-3 h-16 w-16" />
        <p className="mb-4 text-sm text-gray-700">
          Seu acesso ainda não foi liberado pela Beehave. Fale com o administrador.
        </p>
        <button className={btnSecCls} onClick={() => supabase.auth.signOut()}>Sair</button>
      </div>
    );
  } else {
    conteudo = (
      <>
        <header className="relative mb-6 flex items-center justify-between gap-3 overflow-hidden rounded-3xl bg-white px-5 py-4 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.22)] ring-1 ring-black/5">
          {/* Faixa fina com a cor da marca, igual ao login */}
          <div className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: AMARELO_MARCA }} />
          <div className="flex items-center gap-3">
            <img src={ICONE_ABELHA} alt="" aria-hidden="true" className="bh-voo h-11 w-11" />
            <img src={NOME_MARCA} alt="Beehave" className="hidden h-7 w-auto sm:block" />
            <div className="sm:ml-2 sm:border-l sm:border-gray-200 sm:pl-4">
              <p className="font-bold text-gray-900">Olá, {perfil.nome.split(' ')[0]}</p>
              <p className="text-xs text-gray-500">{NOME_PAPEL[perfil.papel]}</p>
            </div>
          </div>
          <button className={btnSecCls} onClick={() => supabase.auth.signOut()}>Sair</button>
        </header>
        {termoOk && (
          <div className="bh-entrar">
            {perfil.papel === 'admin' ? <AdminPanel perfil={perfil} /> : <CheckinPanel perfil={perfil} />}
          </div>
        )}

        {/* Primeiro acesso neste aparelho: pede o aceite do termo */}
        {!termoOk && (
          <JanelaTermo
            onAceitar={() => { marcarTermoAceito(perfil.id); setTermoOk(true); }}
            onFechar={() => supabase.auth.signOut()}
          />
        )}
      </>
    );
  }

  return (
    <div className={`min-h-screen bg-amber-50/40 px-4 pb-12 ${perfil && session ? 'pt-4 sm:pt-8' : 'pt-28'}`}>
      <style>{ANIMACOES_LOGIN}</style>
      <ConfirmacaoHost />
      <div className="mx-auto max-w-5xl">{conteudo}</div>
    </div>
  );
}