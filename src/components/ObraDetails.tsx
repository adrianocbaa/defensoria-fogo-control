import { formatarAvancoFisico } from "@/lib/rdoElegibilidade";
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { X, MapPin, Calendar, Building2, Users, FileText, Image, Eye, Loader2, DollarSign, TrendingUp } from 'lucide-react';
import { PhotoGalleryCollapsible } from '@/components/PhotoGalleryCollapsible';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useIsMobile } from '@/hooks/use-mobile';
import { useMedicoesFinanceiro } from '@/hooks/useMedicoesFinanceiro';
import { useRdoProgressByObra } from '@/hooks/useRdoProgressByObra';
import { type Obra, type ObraStatus } from '@/data/mockObras';
import { DetailsLoadingSkeleton, PhotoGalleryLoadingSkeleton } from '@/components/LoadingStates';
import { formatCurrency, formatPercentageValue } from '@/lib/formatters';
import { MedicaoProgressBar } from '@/components/MedicaoProgressBar';
import { openObraDocument } from '@/lib/obraDocumentUrl';
import { useCanEditObra } from '@/hooks/useCanEditObra';
import { AlterarInicioObraModal } from '@/components/obras/AlterarInicioObraModal';
import { toast } from 'sonner';


interface ObraDetailsProps {
  obra: Obra | null;
  isOpen: boolean;
  onClose: () => void;
  loading?: boolean;
}

const getStatusColor = (status: ObraStatus) => {
  switch (status) {
    case 'concluida': return 'bg-green-500';
    case 'em_andamento': return 'bg-blue-500';
    case 'planejada': return 'bg-orange-500';
    case 'paralisada': return 'bg-red-500';
    default: return 'bg-gray-500';
  }
};

const getStatusLabel = (status: ObraStatus) => {
  switch (status) {
    case 'concluida': return 'Concluída';
    case 'em_andamento': return 'Em Andamento';
    case 'planejada': return 'Planejada';
    case 'paralisada': return 'Paralisada';
    default: return status;
  }
};

const toDMS = (value: number, isLat: boolean) => {
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = ((minFloat - min) * 60).toFixed(2);
  const hemi = isLat ? (value >= 0 ? 'N' : 'S') : (value >= 0 ? 'E' : 'W');
  return `${deg}°${min}'${sec}"${hemi}`;
};

const formatCoordDMS = (lat: number, lng: number) => `${toDMS(lat, true)} ${toDMS(lng, false)}`;

const formatDate = (dateString: string) => {
  // Parse date string as local date to avoid timezone issues
  if (dateString.includes('T')) {
    return new Date(dateString).toLocaleDateString('pt-BR');
  }
  // For YYYY-MM-DD format, parse as local date
  const [year, month, day] = dateString.split('-').map(Number);
  const localDate = new Date(year, month - 1, day);
  return localDate.toLocaleDateString('pt-BR');
};

function ObraDetailsContent({ obra, onClose, loading }: { obra: Obra; onClose: () => void; loading?: boolean }) {
  const [photosLoading, setPhotosLoading] = useState(true);
  const [inicioModalOpen, setInicioModalOpen] = useState(false);
  const { canEditObra } = useCanEditObra(obra.id);
  const navigate = useNavigate();
  
  // Buscar dados financeiros das medições
  const { dados: dadosFinanceiros, loading: loadingFinanceiro, error: financeiroError } = useMedicoesFinanceiro(obra.id);
  
  // Buscar andamento do RDO
  const { data: rdoProgress, isLoading: loadingRdo, isError: rdoError } = useRdoProgressByObra(obra.id, true);
  
  // Usar dados das medições se disponíveis, senão usar dados da obra
  const temDadosEstruturados = dadosFinanceiros.temPlanilha;
  const valorInicial = temDadosEstruturados ? dadosFinanceiros.valorTotalOriginal : (obra?.valor || 0);
  const valorAditivado = temDadosEstruturados ? dadosFinanceiros.totalAditivo : ((obra as any)?.valor_aditivado || 0);
  const valorFinal = temDadosEstruturados ? dadosFinanceiros.totalContrato : (valorInicial + valorAditivado); // Valor Final = Total do Contrato
  const valorExecutado = (temDadosEstruturados || dadosFinanceiros.marcos.length > 0)
    ? dadosFinanceiros.valorAcumulado
    : (obra?.valorExecutado || 0); // Valor Executado = Valor Acumulado
  const percentualFinanceiro = (temDadosEstruturados || dadosFinanceiros.marcos.length > 0)
    ? dadosFinanceiros.percentualExecutado
    : (valorFinal > 0 ? Math.min(100, Math.max(0, valorExecutado / valorFinal * 100)) : 0);
  const [anoFim, mesFim, diaFim] = obra.previsaoTermino?.slice(0, 10).split('-').map(Number) || [];
  const prazoFinal = anoFim && mesFim && diaFim ? new Date(anoFim, mesFim - 1, diaFim) : null;
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diasRestantes = prazoFinal ? Math.max(0, Math.ceil((prazoFinal.getTime() - hoje.getTime()) / 86400000)) : null;
  
  // Simulate photo loading delay
  React.useEffect(() => {
    if (obra.fotos && obra.fotos.length > 0) {
      const timer = setTimeout(() => setPhotosLoading(false), 800);
      return () => clearTimeout(timer);
    } else {
      setPhotosLoading(false);
    }
  }, [obra.fotos?.length]);

  if (loading) {
    return <DetailsLoadingSkeleton />;
  }

  const fotos = obra.fotos || [];
  const documentos = obra.documentos || [];
  
  // Convert photos to PhotoMetadata format, handling both new object format and legacy URL arrays
  const photosWithMetadata = fotos.map((photo: any, index) => {
    // Handle null/undefined photos
    if (!photo) {
      return {
        url: '',
        uploadedAt: new Date().toISOString(),
        fileName: `foto-${index + 1}.jpg`,
        monthFolder: undefined,
        isCover: false
      };
    }

    // If photo is already an object with metadata, use it
    if (typeof photo === 'object' && photo.url) {
      return {
        url: photo.url,
        uploadedAt: photo.uploadedAt || new Date().toISOString(),
        fileName: photo.fileName || `foto-${index + 1}.jpg`,
        monthFolder: photo.monthFolder,
        isCover: photo.isCover || false
      };
    }
    
    // Legacy support: if photo is just a URL string
    const url = typeof photo === 'string' ? photo : String(photo);
    const monthMatch = url.match(/\/obras\/(\d{4}-\d{2})\//);
    return {
      url,
      uploadedAt: new Date().toISOString(),
      fileName: url.split('/').pop() || `foto-${index + 1}.jpg`,
      monthFolder: monthMatch ? monthMatch[1] : undefined,
      isCover: false
    };
  }).filter(photo => photo.url); // Remove photos with empty URLs
  
  // Sort photos: cover photo first, then others
  const sortedPhotos = [...photosWithMetadata].sort((a, b) => {
    if (a.isCover) return -1;
    if (b.isCover) return 1;
    return 0;
  });

  return (
    <div className="space-y-4 lg:space-y-6 animate-fade-in">
      {/* Header com foto principal */}
      <div className="relative">
        {sortedPhotos.length > 0 && (
          <div className="w-full h-48 lg:h-64 rounded-lg overflow-hidden mb-4 relative">
            <img
              src={sortedPhotos[0].url}
              alt="Foto principal da obra"
              className="w-full h-full object-cover"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                target.src = 'https://images.unsplash.com/photo-1581094794329-c8112a89af12?w=800';
              }}
            />
            {sortedPhotos[0].isCover && (
              <div className="absolute top-2 right-2 bg-primary text-primary-foreground text-xs px-3 py-1 rounded-full shadow-lg">
                Foto de Capa
              </div>
            )}
          </div>
        )}
        
        <div className="flex items-start justify-between">
          <div className="space-y-2 min-w-0 flex-1">
            <h2 className="text-lg lg:text-2xl font-bold leading-tight break-words">{obra.nome}</h2>
            <div className="flex items-center gap-2">
              <MapPin className="h-3 w-3 lg:h-4 lg:w-4 text-muted-foreground flex-shrink-0" />
              <span className="text-sm lg:text-base text-muted-foreground">{obra.municipio}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className={`${getStatusColor(obra.status)} text-white border-none text-xs lg:text-sm transition-all hover:scale-105`}>
                {getStatusLabel(obra.status)}
              </Badge>
              <Badge variant="outline" className="text-xs lg:text-sm">{obra.tipo}</Badge>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button variant="ghost" size="icon" onClick={onClose} className="hover:bg-destructive/10 hover:text-destructive transition-colors">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

       <div className="grid grid-cols-3 gap-2 sm:gap-3" aria-label="Progresso da obra">
         <div className="min-w-0 space-y-2 border rounded-md p-2 sm:p-3">
           <p className="text-xs text-muted-foreground">Andamento físico</p>
            <p className="text-base sm:text-lg font-semibold text-primary">{loadingRdo ? '…' : rdoError || rdoProgress == null ? 'Indisponível' : `${formatarAvancoFisico(rdoProgress)}%`}</p>
            <Progress value={rdoProgress == null ? 0 : Math.min(100, Math.max(0, rdoProgress))} color="blue" className="h-2" aria-label="Andamento físico" />
         </div>
         <div className="min-w-0 space-y-2 border rounded-md p-2 sm:p-3">
           <p className="text-xs text-muted-foreground">Valor pago</p>
            <p className="text-base sm:text-lg font-semibold text-primary">{loadingFinanceiro ? '…' : financeiroError ? 'Indisponível' : `${percentualFinanceiro.toFixed(2)}%`}</p>
           <Progress value={percentualFinanceiro} color="green" className="h-2" aria-label="Valor pago" />
         </div>
         <div className="min-w-0 space-y-2 border rounded-md p-2 sm:p-3">
           <p className="text-xs text-muted-foreground">Tempo restante</p>
           <p className="text-base sm:text-lg font-semibold">{diasRestantes === null ? '—' : `${diasRestantes} dias`}</p>
           <p className="text-xs text-muted-foreground">{diasRestantes === null ? 'Sem previsão' : diasRestantes === 0 ? 'Prazo encerrado' : 'Até a previsão de término'}</p>
         </div>
       </div>

       <Separator />

      {/* Accordion com seções organizadas */}
      <Accordion type="multiple" defaultValue={["geral", "prazos", "financeiro", "fotos"]} className="space-y-2">
        
        {/* Informações Gerais */}
        <AccordionItem value="geral" className="border rounded-lg">
          <AccordionTrigger className="px-4 hover:no-underline">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4" />
              <span className="font-semibold">Informações Gerais</span>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <span className="text-sm font-medium text-muted-foreground">Contrato:</span>
                <p className="text-sm">{(obra as any).n_contrato || 'Não informado'}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Objeto:</span>
                <p className="text-sm">{obra.nome}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Situação:</span>
                <p className="text-sm">{getStatusLabel(obra.status)}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Tipo:</span>
                <p className="text-sm">{obra.tipo === 'Adequações' ? 'Custeio' : 'Investimento'}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Nº do Procedimento SEI:</span>
                <p className="text-sm">{(obra as any).sei_numero || 'Não informado'}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Empresa Responsável:</span>
                <p className="text-sm">{obra.empresaResponsavel || 'Não informado'}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Fiscal Titular:</span>
                <p className="text-sm">{obra.secretariaResponsavel || 'Não informado'}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Gestor do Contrato:</span>
                <p className="text-sm">{obra.responsavelProjeto || '-'}</p>
              </div>
              <div className="md:col-span-2">
                <span className="text-sm font-medium text-muted-foreground">Endereço:</span>
                <p className="text-sm">{obra.endereco_completo || 'Não informado'}</p>
              </div>
              {obra.coordenadas && obra.coordenadas[0] != null && obra.coordenadas[1] != null && (
                <div className="md:col-span-2">
                  <span className="text-sm font-medium text-muted-foreground flex items-center gap-1">
                    <MapPin className="h-3 w-3" /> Localização:
                  </span>
                  <p className="text-sm">
                    Coordenadas: {obra.coordenadas[0].toFixed(6)}, {obra.coordenadas[1].toFixed(6)}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Graus: {formatCoordDMS(obra.coordenadas[0], obra.coordenadas[1])}
                  </p>
                </div>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Prazos de Execução */}
        <AccordionItem value="prazos" className="border rounded-lg">
          <AccordionTrigger className="px-4 hover:no-underline">
            <div className="flex items-center gap-2">
              <Calendar className="h-4 w-4" />
              <span className="font-semibold">Prazos de Execução</span>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <span className="text-sm font-medium text-muted-foreground">Início previsto (NAD):</span>
                <p className="text-sm">{obra.data_inicio_prevista ? formatDate(obra.data_inicio_prevista) : 'Não informado'}</p>
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Data de início (efetiva):</span>
                <div className="flex items-center gap-2">
                  <p className="text-sm">{obra.dataInicio ? formatDate(obra.dataInicio) : 'Não informado'}</p>
                  {canEditObra && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => setInicioModalOpen(true)}
                    >
                      Alterar
                    </Button>
                  )}
                </div>
                {obra.data_inicio_prevista && obra.dataInicio && obra.data_inicio_prevista !== obra.dataInicio && (
                  <p className="text-xs text-muted-foreground">Antecipada/adiada em relação à NAD</p>
                )}
              </div>
              <div>
                <span className="text-sm font-medium text-muted-foreground">Data prevista de término:</span>
                <p className="text-sm">{obra.previsaoTermino ? formatDate(obra.previsaoTermino) : 'Não informado'}</p>
              </div>

              {/* Término da Obra - exibida apenas quando obra está concluída */}
              {obra.status === 'concluida' && obra.data_termino_real && (
                <div>
                  <span className="text-sm font-medium text-green-600 dark:text-green-400">Término da obra:</span>
                  <p className="text-sm font-semibold text-green-700 dark:text-green-300">
                    {formatDate(obra.data_termino_real)}
                  </p>
                </div>
              )}
              {obra.tempo_obra && (
                <div>
                  <span className="text-sm font-medium text-muted-foreground">Prazo inicial:</span>
                  <p className="text-sm">{obra.tempo_obra} dias</p>
                </div>
              )}
              {obra.aditivo_prazo && obra.aditivo_prazo > 0 && (
                <>
                  <div>
                    <span className="text-sm font-medium text-muted-foreground">Aditivo de prazo:</span>
                    <p className="text-sm">{obra.aditivo_prazo} dias</p>
                  </div>
                  <div>
                    <span className="text-sm font-medium text-muted-foreground">Prazo final:</span>
                    <p className="text-sm font-medium text-primary">{(obra.tempo_obra || 0) + obra.aditivo_prazo} dias</p>
                  </div>
                </>
              )}
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Informações Financeiras */}
        <AccordionItem value="financeiro" className="border rounded-lg">
          <AccordionTrigger className="px-4 hover:no-underline">
            <div className="flex items-center gap-2">
              <DollarSign className="h-4 w-4" />
              <span className="font-semibold">Informações Financeiras</span>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            <div className="space-y-4">
              {loadingFinanceiro ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Carregando dados das medições...
                </div>
              ) : dadosFinanceiros.valorTotalOriginal > 0 ? (
                <div className="mb-2 p-2 bg-blue-50 border border-blue-200 rounded-md">
                  <p className="text-xs text-blue-700">
                    ✓ Dados atualizados com base nas medições registradas
                  </p>
                </div>
              ) : (
                <div className="mb-2 p-2 bg-yellow-50 border border-yellow-200 rounded-md">
                  <p className="text-xs text-yellow-700">
                    ⚠️ Nenhuma medição encontrada. Exibindo dados do contrato original.
                  </p>
                </div>
              )}
              
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <span className="text-sm font-medium text-muted-foreground">Valor Inicial do Contrato:</span>
                  <p className="text-lg font-semibold">{formatCurrency(valorInicial)}</p>
                </div>
                <div>
                  <span className="text-sm font-medium text-muted-foreground">Valor Aditivado:</span>
                  <p className="text-lg font-semibold">{formatCurrency(valorAditivado)}</p>
                </div>
                <div>
                  <span className="text-sm font-medium text-muted-foreground">Valor Final:</span>
                  <p className="text-lg font-semibold text-primary">{formatCurrency(valorFinal)}</p>
                </div>
              </div>
              
              <Separator />
              
              <div className="space-y-4">
                {/* Andamento da Obra (RDO) - Ocultar se 0% */}
                {rdoProgress != null && rdoProgress > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-muted-foreground">Andamento da Obra:</span>
                      <span className="text-lg font-semibold text-blue-600">{formatarAvancoFisico(rdoProgress)}%</span>
                    </div>
                    <Progress value={Math.min(rdoProgress, 100)} className="h-2" color="blue" />
                  </div>
                )}

                {/* Barra de progresso das medições */}
                {dadosFinanceiros.marcos.length > 0 && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-muted-foreground">Medições:</span>
                      <span className="text-sm font-semibold text-green-600">
                        {Math.min(dadosFinanceiros.percentualExecutado, 100).toFixed(2)}%
                      </span>
                    </div>
                    <MedicaoProgressBar
                      marcos={dadosFinanceiros.marcos}
                      totalContrato={dadosFinanceiros.totalContrato}
                      height={8}
                      color="green"
                    />
                  </div>
                )}
              </div>
            </div>
          </AccordionContent>
        </AccordionItem>

        {/* Fotos */}
        <AccordionItem value="fotos" className="border rounded-lg">
          <AccordionTrigger className="px-4 hover:no-underline">
            <div className="flex items-center gap-2">
              <Image className="h-4 w-4" />
              <span className="font-semibold">Álbum de Fotos ({sortedPhotos.length})</span>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            {sortedPhotos.length > 0 ? (
              photosLoading ? (
                <PhotoGalleryLoadingSkeleton count={sortedPhotos.length} />
              ) : (
                <PhotoGalleryCollapsible photos={sortedPhotos} />
              )
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhuma foto cadastrada</p>
            )}
          </AccordionContent>
        </AccordionItem>

        {/* Documentos */}
        <AccordionItem value="documentos" className="border rounded-lg">
          <AccordionTrigger className="px-4 hover:no-underline">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4" />
              <span className="font-semibold">Documentos ({documentos.length})</span>
            </div>
          </AccordionTrigger>
          <AccordionContent className="px-4 pb-4">
            {documentos.length > 0 ? (
              <div className="space-y-2">
                {documentos.map((doc: any, index) => {
                  const nome = doc?.nome || doc?.name || `Documento ${index + 1}`;
                  const url = doc?.url || doc?.link || '';
                  return (
                    <div 
                      key={index} 
                      className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/50 transition-all duration-200 group"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <FileText className="h-4 w-4 text-red-500 flex-shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">{nome}</p>
                          <p className="text-xs text-muted-foreground">{doc?.tipo || doc?.type || 'Documento'}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={!url}
                          onClick={async () => {
                            const ok = url && (await openObraDocument(url, nome, false));
                            if (!ok) toast.error('Não foi possível abrir o documento');
                          }}
                          title="Visualizar"
                        >
                          <Eye className="h-4 w-4" />
                        </Button>
                      </div>

                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground text-center py-4">Nenhum documento anexado</p>
            )}
          </AccordionContent>
        </AccordionItem>

      </Accordion>

      <AlterarInicioObraModal
        open={inicioModalOpen}
        onOpenChange={setInicioModalOpen}
        obraId={obra.id}
        dataInicioAtual={obra.dataInicio || null}
        dataInicioPrevista={obra.data_inicio_prevista || null}
        prazoTotalDias={(obra.tempo_obra ?? 0) + (obra.aditivo_prazo ?? 0)}
      />
    </div>
  );
}

export function ObraDetails({ obra, isOpen, onClose, loading = false }: ObraDetailsProps) {
  const isMobile = useIsMobile();

  if (!obra && !loading) return null;

  if (isMobile) {
    return (
      <Dialog open={isOpen} onOpenChange={onClose}>
        <DialogContent className="max-w-[95vw] max-h-[90vh] overflow-y-auto p-3 lg:p-6">
          <DialogHeader className="sr-only">
            <DialogTitle>Detalhes da Obra</DialogTitle>
          </DialogHeader>
          {obra && <ObraDetailsContent obra={obra} onClose={onClose} loading={loading} />}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Sheet open={isOpen} onOpenChange={onClose}>
      <SheetContent 
        side="right" 
        className="w-[90vw] sm:w-[600px] lg:w-[700px] xl:w-[800px] sm:max-w-none overflow-y-auto p-3 lg:p-6"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Detalhes da Obra</SheetTitle>
        </SheetHeader>
        {obra && <ObraDetailsContent obra={obra} onClose={onClose} loading={loading} />}
      </SheetContent>
    </Sheet>
  );
}