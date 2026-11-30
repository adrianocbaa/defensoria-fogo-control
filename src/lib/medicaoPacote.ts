import JSZip from 'jszip';

export interface FotoPacote {
  id: string;
  url: string;
  data?: string;
  originalName?: string;
}
export interface ArquivoPacote { filename: string; blob: Blob }
export interface PacoteMedicao {
  folderName: string;
  files: ArquivoPacote[];
  totalFotos: number;
  fotosSalvas: number;
  falhas: string[];
}
export interface DiretorioPacote {
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DiretorioPacote>;
  getFileHandle(name: string, options: { create: boolean }): Promise<{
    createWritable(): Promise<{ write(blob: Blob): Promise<void>; close(): Promise<void>; abort(): Promise<void> }>;
  }>;
}
export type DirectoryPicker = (options: { mode: 'readwrite' }) => Promise<DiretorioPacote>;

export function sanitizarNomePacote(nome: string): string {
  return nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100) || 'Obra';
}
export function nomesPacoteMedicao(numero: number, obra: string) {
  const nome = sanitizarNomePacote(obra);
  return {
    folderName: `${numero}a_Medicao_${nome}`,
    filename: `Relatorio_Medicao_${String(numero).padStart(2, '0')}_${nome}.docx`,
  };
}
export function nomeUnicoArquivo(nome: string, usados: Set<string>): string {
  const dot = nome.lastIndexOf('.');
  const base = dot < 0 ? nome : nome.slice(0, dot);
  const ext = dot < 0 ? '' : nome.slice(dot);
  let candidato = nome;
  let n = 2;
  while (usados.has(candidato.toLowerCase())) candidato = `${base}_${String(n++).padStart(2, '0')}${ext}`;
  usados.add(candidato.toLowerCase());
  return candidato;
}
const extensoes: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'image/bmp': 'bmp', 'image/tiff': 'tiff', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif',
};
export async function fetchFotoOriginal(
  url: string,
  resolver: (url: string) => Promise<string | null> = async u => u,
): Promise<Blob> {
  // Remove image-transform endpoints, never resize or re-encode the original.
  const original = url.replace('/storage/v1/render/image/', '/storage/v1/object/');
  const resolved = await resolver(original);
  if (!resolved) throw new Error('Foto indisponível');
  const response = await fetch(resolved, { mode: 'cors', signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error('Foto indisponível');
  const blob = await response.blob();
  if (!blob.size || blob.type.includes('text/') || blob.type.includes('application/json')) throw new Error('Foto inválida');
  return blob;
}
export function nomeFotoPacote(foto: FotoPacote, indice: number, blob: Blob): string {
  const origemNome = foto.originalName || foto.url.split(/[?#]/)[0];
  const extOriginal = origemNome.match(/\.(jpe?g|png|webp|gif|bmp|tiff?|heic|heif|avif)$/i)?.[1].toLowerCase();
  const ext = extOriginal || extensoes[blob.type.split(';')[0].toLowerCase()] || 'bin';
  const data = foto.data?.match(/^\d{4}-\d{2}-\d{2}(?=$|T)/)?.[0];
  return `Foto_${String(indice + 1).padStart(2, '0')}${data ? `_${data}` : ''}.${ext}`;
}
export async function prepararPacoteMedicao(
  numero: number, obra: string, fotos: readonly FotoPacote[],
  buildWord: () => Promise<ArquivoPacote>,
  carregarFoto: (foto: FotoPacote) => Promise<Blob> = foto => fetchFotoOriginal(foto.url),
  progresso: (etapa: string) => void = () => {},
): Promise<PacoteMedicao> {
  progresso('Gerando relatório');
  const word = await buildWord();
  const files = [word];
  const falhas: string[] = [];
  const usados = new Set<string>();
  for (let i = 0; i < fotos.length; i++) {
    progresso(`Baixando fotos (${i + 1}/${fotos.length})`);
    const foto = fotos[i];
    try {
      const blob = await carregarFoto(foto);
      const filename = nomeUnicoArquivo(nomeFotoPacote(foto, i, blob), usados);
      files.push({ filename: `Fotos/${filename}`, blob });
    } catch {
      falhas.push(foto.id);
      // IDs are sufficient for diagnosis; never log signed URLs or tokens.
      console.warn('Foto não pôde ser baixada para o pacote', { id: foto.id });
    }
  }
  return { folderName: nomesPacoteMedicao(numero, obra).folderName, files, totalFotos: fotos.length, fotosSalvas: files.length - 1, falhas };
}
export async function gerarZipMedicao(pacote: PacoteMedicao): Promise<ArquivoPacote> {
  const zip = new JSZip();
  zip.folder('Fotos');
  for (const file of pacote.files) zip.file(file.filename, await file.blob.arrayBuffer());
  const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' });
  return { blob: new Blob([new Uint8Array(bytes).buffer], { type: 'application/zip' }), filename: `${pacote.folderName}.zip` };
}
export async function escolherDiretorioPacote(picker: DirectoryPicker): Promise<DiretorioPacote | null> {
  try { return await picker({ mode: 'readwrite' }); }
  catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return null;
    throw error;
  }
}
export async function salvarPacoteDiretorio(pai: DiretorioPacote, pacote: PacoteMedicao): Promise<void> {
  // Avoid silently overwriting a previous package or leaving old unselected photos.
  let nome = pacote.folderName;
  for (let n = 2; ; n++) {
    try { await pai.getDirectoryHandle(nome); }
    catch (error) {
      if (error instanceof Error && error.name === 'NotFoundError') break;
      throw error;
    }
    nome = `${pacote.folderName}_${String(n).padStart(2, '0')}`;
  }
  const dir = await pai.getDirectoryHandle(nome, { create: true });
  const fotos = await dir.getDirectoryHandle('Fotos', { create: true });
  for (const file of pacote.files) {
    const destino = file.filename.startsWith('Fotos/') ? fotos : dir;
    const handle = await destino.getFileHandle(file.filename.split('/').pop() || file.filename, { create: true });
    const writable = await handle.createWritable();
    try { await writable.write(file.blob); await writable.close(); }
    catch (error) { await writable.abort().catch(() => {}); throw error; }
  }
}