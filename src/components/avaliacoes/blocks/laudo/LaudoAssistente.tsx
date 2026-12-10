import { useEffect, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, Eye, History, Lock, MessageSquare, Pencil, RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useAvalQuery } from '../../useAvaliacao';
import { EngineCallError, db, engine, rpc } from '@/lib/avaliacao/api';
import { avalErrorMessage } from '@/lib/avaliacao/errors';
import { fmtDateTime } from '@/lib/avaliacao/labels';
import {
  DESCRICAO_CARD, MSG_DADO_PROTEGIDO, SUBTITULO_MODAL, type PerguntaAssistente, fatosConhecidos, fontesDoAssistente, limparRespostas,
  organizarPerguntas, perguntasPendentes, protegidosDoTopico, respostasAlteradas, situacaoAssistente, tentaAlterarProtegido,
  textoAplicadoPeloAssistente, tipoResposta, tituloModal,
} from '@/lib/avaliacao/laudoDif';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Secao = Record<string, any>;

export const ID_VERSOES_ANTERIORES = 'laudo-versoes-anteriores';

function Etapa({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-label={`Etapa ${n}: ${titulo}`} className="space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground" aria-hidden>{n}</span>{titulo}
      </h3>
      <div className="space-y-3 sm:pl-8">{children}</div>
    </section>
  );
}

function CampoResposta({ id, pergunta, valor, disabled, onChange }: { id: string; pergunta: PerguntaAssistente; valor: string; disabled: boolean; onChange: (v: string) => void }) {
  const tipo = tipoResposta(pergunta);
  if (tipo === 'sim_nao') {
    return (
      <div role="radiogroup" aria-labelledby={`${id}-l`} className="flex gap-2">
        {['Sim', 'Não'].map((o) => <Button key={o} type="button" size="sm" role="radio" aria-checked={valor === o} variant={valor === o ? 'default' : 'outline'} disabled={disabled} onClick={() => onChange(valor === o ? '' : o)}>{o}</Button>)}
      </div>
    );
  }
  if (tipo === 'select') {
    return (
      <select id={id} value={valor} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">
        <option value="">Selecione…</option>
        {(pergunta.opcoes ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (tipo === 'multipla') {
    const marcados = valor.split(';').map((v) => v.trim()).filter(Boolean);
    return (
      <div role="group" aria-labelledby={`${id}-l`} className="flex flex-wrap gap-x-4 gap-y-1.5">
        {(pergunta.opcoes ?? []).map((o) => (
          <label key={o} className="flex items-center gap-1.5 text-sm">
            <input type="checkbox" className="h-4 w-4" disabled={disabled} checked={marcados.includes(o)}
              onChange={(e) => onChange((e.target.checked ? [...marcados, o] : marcados.filter((m) => m !== o)).join('; '))} />{o}
          </label>
        ))}
      </div>
    );
  }
  if (tipo === 'texto') return <Input id={id} value={valor} disabled={disabled} maxLength={300} onChange={(e) => onChange(e.target.value)} />;
  return <Textarea id={id} rows={2} value={valor} disabled={disabled} maxLength={1500} onChange={(e) => onChange(e.target.value)} />;
}

export function LaudoAssistente({ avaliacaoId, secao, rotulo, fatos, tokens, conclusao, canEdit, dirty, onChanged, onVerContexto }: {
  avaliacaoId: string; secao: Secao; rotulo: string; fatos: Record<string, string>; tokens: { codigo: string; descricao: string }[];
  conclusao: { rotulo: string; valor: string }[]; canEdit: boolean; dirty: boolean;
  onChanged: () => void; onVerContexto: (c: Secao) => void;
}) {
  const [aberto, setAberto] = useState(false);
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [editando, setEditando] = useState<string[]>([]);
  const [mensagem, setMensagem] = useState('');
  const [avisoProtegido, setAvisoProtegido] = useState(false);
  const [proposta, setProposta] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => { setRespostas({}); setEditando([]); setMensagem(''); setAvisoProtegido(false); setAberto(false); }, [secao.id]);

  const side = useAvalQuery(avaliacaoId, `laudo-assist-${secao.id}`, async () => {
    const [ai, msgs] = await Promise.all([
      db.from('avaliacao_ai_conteudos').select('*').eq('context_id', secao.id).order('created_at', { ascending: false }).limit(10),
      db.from('laudo_secao_mensagens').select('id, papel, conteudo, perguntas, ai_conteudo_id, created_at').eq('secao_id', secao.id).order('created_at', { ascending: true }).limit(60),
    ]);
    return { ai: (ai.data ?? []) as Secao[], msgs: (msgs.data ?? []) as Secao[] };
  });
  const valores = useAvalQuery(avaliacaoId, 'laudo-marcadores', () => rpc<Record<string, string | null>>('aval_tokens', { p_avaliacao: avaliacaoId }), aberto);

  const assistido = secao.classe === 'ASSISTIDO';
  const perguntas = (assistido ? secao.perguntas ?? [] : []) as PerguntaAssistente[];
  const salvas = (secao.respostas ?? {}) as Record<string, string>;
  const atuais = { ...salvas, ...respostas };
  const respDirty = respostasAlteradas(salvas, atuais);
  const ais = side.data?.ai ?? [];
  const msgs = side.data?.msgs ?? [];
  const sugestao = ais.find((c) => c.status === 'PROPOSTO') ?? null;
  const sit = situacaoAssistente(secao, { fatos, propostaPendente: !!sugestao, textoAplicado: textoAplicadoPeloAssistente(secao.conteudo, ais) });
  const faltam = perguntasPendentes(perguntas, atuais, fatos).length;
  const org = organizarPerguntas(perguntas, salvas, fatos);
  const aResponder = [...org.pendentes, ...org.respondidas.filter((p) => editando.includes(p.id))];
  const jaRespondidas = org.respondidas.filter((p) => !editando.includes(p.id));
  const conhecidos = fatosConhecidos(secao.codigo, fatos);
  const protegidos = protegidosDoTopico({ codigo: secao.codigo, textos: [secao.conteudo, secao.texto_base, sugestao?.generated_text], descricoes: tokens, valores: valores.data ?? {}, conclusao });
  const fontes = fontesDoAssistente({ codigo: secao.codigo, fatos, temRespostas: Object.keys(limparRespostas(atuais)).length > 0, temProtegidos: protegidos.length > 0, temTextoBase: !!String(secao.texto_base ?? '').trim() });
  const ultima = msgs[msgs.length - 1];
  const pedidasPeloAssistente: string[] = ultima?.papel === 'ASSISTENTE' && !ultima.ai_conteudo_id && Array.isArray(ultima.perguntas) && faltam === 0 ? ultima.perguntas : [];
  const temTexto = !!String(secao.conteudo ?? '').trim();

  const run = async (key: string, fn: () => Promise<unknown>, ok?: string) => {
    setBusy(key);
    try { await fn(); if (ok) toast.success(ok); side.refetch(); onChanged(); return true; }
    catch (e) { toast.error(e instanceof EngineCallError ? e.message : avalErrorMessage(e)); return false; }
    finally { setBusy(null); }
  };
  const gravarRespostas = async () => {
    const { error } = await db.from('laudo_secoes').update({ respostas: limparRespostas(atuais) }).eq('id', secao.id);
    if (error) throw error;
    setRespostas({}); setEditando([]);
  };
  const salvarRespostas = () => run('resp', gravarRespostas, 'Respostas registradas.');
  const pedir = (modo: 'GERAR' | 'MELHORAR') => {
    if (modo === 'GERAR' && tentaAlterarProtegido(mensagem)) { setAvisoProtegido(true); return; }
    return run(`ai-${modo}`, async () => {
      if (dirty) throw new EngineCallError('local', 'Salve o texto do tópico antes de usar o assistente.');
      if (respDirty) await gravarRespostas();
      const anteriores = ais.filter((c) => c.status === 'PROPOSTO');
      const texto = modo === 'GERAR' ? mensagem.trim() : '';
      const r = await engine({ action: 'ai_secao', secao_id: secao.id, modo, ...(texto ? { mensagem: texto } : {}) });
      setMensagem(''); setAvisoProtegido(false);
      if (r?.perguntas?.length) { toast.message('O assistente precisa de mais informações. Veja em “Precisamos complementar”.'); return; }
      // A sugestão nova substitui a anterior, que fica no histórico como descartada.
      for (const c of anteriores) await rpc('aval_ai_decide', { p_conteudo: c.id, p_aprovar: false, p_texto: null });
      toast.success('Texto sugerido pronto para sua revisão.');
      if (r?.alertas?.length) toast.warning(r.alertas.join(' '));
    });
  };
  const aplicar = async (c: Secao) => {
    const ok = await run(`aid-${c.id}`, async () => {
      if (dirty) throw new EngineCallError('local', 'Salve o texto do tópico antes de aplicar a sugestão.');
      const texto = proposta[c.id] ?? c.generated_text;
      await rpc('aval_ai_decide', { p_conteudo: c.id, p_aprovar: true, p_texto: texto });
      const { error } = await db.from('laudo_secoes').update({ conteudo: texto }).eq('id', c.context_id);
      if (error) throw error;
    }, 'Texto aplicado ao tópico. Ele fica em revisão até ser aprovado na tela principal.');
    if (ok) setAberto(false);
  };
  const descartar = (c: Secao) => run(`aid-${c.id}`, () => rpc('aval_ai_decide', { p_conteudo: c.id, p_aprovar: false, p_texto: null }), 'Sugestão descartada. Ela permanece no histórico.');
  const alternar = (o: boolean) => {
    if (!o && canEdit && respDirty) void run('resp', gravarRespostas, 'Respostas registradas.');
    setAberto(o);
  };
  const verVersoes = () => {
    alternar(false);
    setTimeout(() => { const el = document.getElementById(ID_VERSOES_ANTERIORES); el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.focus(); }, 250);
  };

  if (secao.classe === 'ESTRUTURADO') {
    return <div className="rounded-lg border p-3 text-xs text-muted-foreground"><p className="flex items-center gap-1.5 text-sm font-medium text-foreground mb-1"><Bot className="h-4 w-4" aria-hidden />Assistente do tópico</p>
      Este tópico é montado somente com tabelas e valores do sistema (modelo aceito, validação e resultado confirmado). Não há redação por IA.</div>;
  }
  const gerando = busy === 'ai-GERAR' || busy === 'ai-MELHORAR';
  return (
    <>
      <div className="rounded-lg border p-3 space-y-2">
        <p className="flex items-center gap-1.5 text-sm font-medium"><Bot className="h-4 w-4" aria-hidden />Assistente do tópico</p>
        <p role="status" className="flex items-center gap-1.5 text-sm">
          {sit.situacao === 'APROVADO' ? <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            : sit.situacao === 'PENDENTE' || sit.situacao === 'DESATUALIZADO' ? <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />
            : <Sparkles className="h-4 w-4 shrink-0 text-primary" aria-hidden />}
          <span className="font-medium">{sit.rotulo}</span>
        </p>
        <p className="text-xs text-muted-foreground">{DESCRICAO_CARD}</p>
        <Button size="sm" className="w-full" onClick={() => setAberto(true)}>{sit.botao}</Button>
      </div>

      <Dialog open={aberto} onOpenChange={alternar}>
        <DialogContent className="flex max-h-[92vh] w-[calc(100vw-1rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b px-4 py-4 pr-12 text-left sm:px-6">
            <DialogTitle className="text-base sm:text-lg">{tituloModal(rotulo)}</DialogTitle>
            <DialogDescription>{SUBTITULO_MODAL}</DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-6 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6">
            <Etapa n={1} titulo="Informações já disponíveis">
              {conhecidos.length === 0 && protegidos.length === 0 && <p className="text-sm text-muted-foreground">Este tópico não usa dados cadastrais específicos.</p>}
              {conhecidos.length > 0 && (
                <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{conhecidos.map((f) => (
                  <div key={f.chave} className="min-w-0">
                    <dt className="text-xs text-muted-foreground">{f.rotulo}</dt>
                    <dd className={`break-words ${f.valor ? '' : 'italic text-muted-foreground'}`}>{f.valor ?? `Não registrado — informe em ${f.etapa}`}</dd>
                  </div>
                ))}</dl>
              )}
              {protegidos.length > 0 && (
                <div className="rounded-md border bg-muted/40 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-medium"><Lock className="h-3.5 w-3.5" aria-hidden />Dados protegidos — preenchidos pelo sistema, sem edição pelo assistente</p>
                  <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">{protegidos.map((p) => (
                    <div key={p.rotulo} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{p.rotulo}</dt>
                      <dd className="flex items-start gap-1.5 break-words"><Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-label="Dado protegido" />
                        <span className={p.valor ? 'font-medium' : 'italic text-muted-foreground'}>{p.valor ?? 'ainda não disponível'}</span></dd>
                    </div>
                  ))}</dl>
                </div>
              )}
              <p className="text-xs text-muted-foreground">Estes dados não são editados aqui. Para corrigir, use a etapa de origem da avaliação (Imóvel, Mercado, Resultado etc.); o tópico será sinalizado para revisão.</p>
              {fontes.length > 0 && <p className="text-xs"><span className="font-medium">Dados utilizados pelo assistente:</span> {fontes.join(' · ')}</p>}
            </Etapa>

            {assistido && (
              <Etapa n={2} titulo="Precisamos complementar">
                {aResponder.length === 0 && pedidasPeloAssistente.length === 0 && <p className="flex items-center gap-1.5 text-sm"><CheckCircle2 className="h-4 w-4 text-primary" aria-hidden />Nenhuma pergunta pendente neste tópico.</p>}
                {aResponder.length > 0 && (
                  <div className="grid gap-4 sm:grid-cols-2">{aResponder.map((p) => {
                    const id = `q-${secao.id}-${p.id}`;
                    return (
                      <div key={p.id} className={`min-w-0 space-y-1.5 ${tipoResposta(p) === 'textarea' ? '' : 'sm:col-span-1'}`}>
                        <Label id={`${id}-l`} htmlFor={id} className="text-sm font-normal leading-snug">{p.pergunta}{p.obrigatoria ? <span className="text-destructive" aria-label="obrigatória"> *</span> : <span className="text-xs text-muted-foreground"> (opcional)</span>}</Label>
                        <CampoResposta id={id} pergunta={p} valor={atuais[p.id] ?? ''} disabled={!canEdit} onChange={(v) => setRespostas({ ...respostas, [p.id]: v })} />
                      </div>
                    );
                  })}</div>
                )}
                {canEdit && respDirty && <Button size="sm" variant="outline" onClick={salvarRespostas} disabled={!!busy}>{busy === 'resp' ? 'Salvando…' : 'Salvar respostas'}</Button>}

                {(jaRespondidas.length > 0 || org.doSistema.length > 0) && (
                  <details className="rounded-md border p-3 text-sm">
                    <summary className="cursor-pointer text-xs font-medium">Já respondido ({jaRespondidas.length + org.doSistema.length})</summary>
                    <ul className="mt-2 space-y-2">
                      {jaRespondidas.map((p) => (
                        <li key={p.id} className="flex items-start justify-between gap-2">
                          <span className="min-w-0"><span className="block text-xs text-muted-foreground">{p.pergunta}</span><span className="break-words">{salvas[p.id]}</span></span>
                          {canEdit && <Button size="sm" variant="ghost" className="h-7 shrink-0 px-2" onClick={() => setEditando([...editando, p.id])}><Pencil className="mr-1 h-3.5 w-3.5" />Alterar</Button>}
                        </li>
                      ))}
                      {org.doSistema.map((p) => (
                        <li key={p.id}><span className="block text-xs text-muted-foreground">{p.pergunta}</span>
                          <span className="break-words">{fatos[p.dado!]}</span> <span className="text-xs text-muted-foreground">(já registrado no sistema)</span></li>
                      ))}
                    </ul>
                  </details>
                )}

                {pedidasPeloAssistente.length > 0 && (
                  <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                    <p className="font-medium">O assistente ainda precisa saber:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5">{pedidasPeloAssistente.map((p) => <li key={p}>{p}</li>)}</ul>
                    <p className="mt-1 text-xs text-muted-foreground">Responda no campo abaixo e gere o texto novamente.</p>
                  </div>
                )}

                {canEdit && (
                  <div className="space-y-1.5">
                    <Label htmlFor={`msg-${secao.id}`} className="text-sm font-normal">Informação complementar para o assistente <span className="text-xs text-muted-foreground">(opcional)</span></Label>
                    <Textarea id={`msg-${secao.id}`} rows={2} maxLength={4000} value={mensagem} onChange={(e) => { setMensagem(e.target.value); setAvisoProtegido(false); }}
                      placeholder="Ex.: piso cerâmico em todos os ambientes, forro de PVC, divisórias em drywall." aria-describedby={avisoProtegido ? `msg-aviso-${secao.id}` : undefined} />
                    {avisoProtegido && <p id={`msg-aviso-${secao.id}`} role="alert" className="flex items-start gap-1.5 text-sm text-destructive"><Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{MSG_DADO_PROTEGIDO}</p>}
                  </div>
                )}

                {msgs.length > 0 && (
                  <details className="rounded-md border p-3 text-sm">
                    <summary className="cursor-pointer text-xs font-medium"><MessageSquare className="mr-1 inline h-3.5 w-3.5" aria-hidden />Histórico do assistente ({msgs.length})</summary>
                    <ul className="mt-2 max-h-64 space-y-1.5 overflow-auto pr-1">{msgs.map((m) => (
                      <li key={m.id} className={`rounded-md px-2 py-1.5 text-xs ${m.papel === 'USUARIO' ? 'bg-accent sm:ml-10' : 'bg-muted sm:mr-10'}`}>
                        <p className="text-[10px] text-muted-foreground">{m.papel === 'USUARIO' ? 'Você' : 'Assistente'} · {fmtDateTime(m.created_at)}</p>
                        <p className="whitespace-pre-wrap break-words">{m.conteudo}</p>
                        {Array.isArray(m.perguntas) && m.perguntas.length > 0 && <ul className="mt-1 list-disc space-y-0.5 pl-4">{m.perguntas.map((p: string) => <li key={p}>{p}</li>)}</ul>}
                      </li>
                    ))}</ul>
                  </details>
                )}
              </Etapa>
            )}

            <Etapa n={assistido ? 3 : 2} titulo="Texto sugerido">
              {dirty && <p role="status" className="flex items-start gap-1.5 rounded-md border border-destructive/40 bg-destructive/5 p-2 text-sm"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />Há alterações não salvas no texto do tópico. Salve o texto na tela principal antes de gerar ou aplicar.</p>}
              {sugestao ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">{sugestao.modo === 'MELHORAR' ? 'Melhoria de redação' : 'Texto gerado'} em {fmtDateTime(sugestao.created_at)}. Revise e ajuste antes de aplicar; os marcadores entre chaves são preenchidos pelo sistema.</p>
                  {(sugestao.alertas ?? []).map((a: string) => <p key={a} className="flex items-start gap-1.5 text-xs"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{a}</p>)}
                  <Textarea aria-label="Texto sugerido" rows={12} className="text-sm leading-relaxed" disabled={!canEdit} maxLength={20000}
                    value={proposta[sugestao.id] ?? sugestao.generated_text} onChange={(e) => setProposta({ ...proposta, [sugestao.id]: e.target.value })} />
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={() => onVerContexto(sugestao)}><Eye className="mr-1 h-3.5 w-3.5" />Ver contexto utilizado</Button>
                    {canEdit && <Button size="sm" variant="link" className="h-auto p-0 text-xs text-muted-foreground" onClick={() => descartar(sugestao)} disabled={!!busy}>Descartar sugestão</Button>}
                  </div>
                </div>
              ) : gerando ? <p role="status" className="text-sm text-muted-foreground">Gerando o texto no padrão institucional da DIF…</p>
                : !canEdit ? <p className="text-sm text-muted-foreground">Nenhuma sugestão aguardando aplicação. Disponível para quem edita o laudo em rascunho.</p>
                : assistido ? <p className="text-sm text-muted-foreground">{faltam > 0 ? `Responda ${faltam === 1 ? 'a pergunta obrigatória' : `as ${faltam} perguntas obrigatórias`} (*) para liberar a geração do texto.` : 'Tudo pronto. Clique em “Gerar texto” para receber a sugestão no padrão institucional da DIF.'}</p>
                : <p className="text-sm text-muted-foreground">Texto institucional com dados protegidos. O assistente pode apenas melhorar a redação, sem alterar os dados.</p>}
              <Button size="sm" variant="link" className="h-auto p-0 text-xs" onClick={verVersoes}><History className="mr-1 h-3.5 w-3.5" />Ver versões anteriores</Button>
            </Etapa>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t px-4 py-3 sm:flex sm:items-center sm:justify-end sm:px-6 [&>*:last-child:nth-child(odd)]:col-span-2">
            <Button variant="outline" onClick={() => alternar(false)}>{canEdit ? 'Cancelar' : 'Fechar'}</Button>
            {canEdit && temTexto && <Button variant="outline" onClick={() => pedir('MELHORAR')} disabled={!!busy || dirty}><Wand2 className="mr-1 h-4 w-4" />{busy === 'ai-MELHORAR' ? 'Melhorando…' : 'Melhorar redação'}</Button>}
            {canEdit && assistido && (
              <Button variant={sugestao ? 'outline' : 'default'} onClick={() => pedir('GERAR')} disabled={!!busy || dirty || faltam > 0}>
                {sugestao ? <RefreshCw className="mr-1 h-4 w-4" /> : <Sparkles className="mr-1 h-4 w-4" />}{busy === 'ai-GERAR' ? 'Gerando…' : sugestao ? 'Gerar novamente' : 'Gerar texto'}
              </Button>
            )}
            {canEdit && sugestao && <Button onClick={() => aplicar(sugestao)} disabled={!!busy || dirty}><CheckCircle2 className="mr-1 h-4 w-4" />{busy === `aid-${sugestao.id}` ? 'Aplicando…' : 'Aplicar ao tópico'}</Button>}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
