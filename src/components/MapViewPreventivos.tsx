import { useEffect, useRef, useState, useCallback } from 'react';
import { MapContainer, TileLayer, Marker, Tooltip } from 'react-leaflet';
import MarkerClusterGroup from '@/components/MarkerClusterGroup';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { NucleoCentral } from '@/hooks/useNucleosCentral';
import { Button } from './ui/button';
import { X, MapPin, Phone, Mail, Droplets, Target, AlertTriangle, Shield } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { isBefore, addDays, startOfDay, parseISO } from 'date-fns';
import { useIsMobile } from '@/hooks/use-mobile';

// Fix Leaflet default icon
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Create custom pin icons based on status (SVG data URL for reliability)
const createPinIcon = (color: 'green' | 'orange' | 'red' | 'gray'): L.Icon => {
  const colorMap = {
    green: '#22c55e',
    orange: '#f59e0b',
    red: '#ef4444',
    gray: '#9ca3af',
  } as const;

  const hex = colorMap[color];
  const svg = encodeURIComponent(`
    <svg xmlns='http://www.w3.org/2000/svg' width='32' height='48' viewBox='0 0 24 36'>
      <path d='M12 36s9-11.09 9-18A9 9 0 0 0 3 18c0 6.91 9 18 9 18z' fill='${hex}' stroke='white' stroke-width='2'/>
      <circle cx='12' cy='18' r='3.5' fill='white'/>
    </svg>
  `);

  return L.icon({
    iconUrl: `data:image/svg+xml;charset=UTF-8,${svg}`,
    iconSize: [32, 48],
    iconAnchor: [16, 44],
    popupAnchor: [0, -40],
    shadowUrl: undefined,
  });
};

interface NucleusStatus {
  nucleusId: string;
  hasHydrant: boolean;
  totalExtinguishers: number;
  expiredExtinguishers: number;
  expiringSoonExtinguishers: number;
  licenseStatus: 'valid' | 'expired' | 'expiring-soon' | null;
  pinColor: 'green' | 'orange' | 'red';
}

export interface PreventivosStatusSummary {
  regularizados: number;
  atencao: number;
  urgente: number;
}

interface MapViewPreventivosProps {
  nucleos: NucleoCentral[];
  onViewDetails: (nucleusId: string) => void;
  onStatusLoaded?: (summary: PreventivosStatusSummary) => void;
  /** Controlled status filter (from parent). If provided, hides built-in filter bar. */
  statusFilter?: 'all' | 'green' | 'orange' | 'red';
  /** Controlled selected id (from parent list). Centers map on change. */
  selectedNucleusId?: string | null;
  onSelectNucleus?: (id: string) => void;
  /** Emit per-id status map for external filtering/lists. */
  onStatusMapChange?: (map: Record<string, 'green' | 'orange' | 'red'>) => void;
  /** Hide the built-in floating right-side list (parent renders it). */
  hideBuiltInList?: boolean;
  /** Hide the built-in floating selection card. */
  hideSelectedSidebar?: boolean;
  /** Custom map height (CSS). Default 600px. */
  height?: string;
}

export function MapViewPreventivos({
  nucleos,
  onViewDetails,
  onStatusLoaded,
  statusFilter: statusFilterProp,
  selectedNucleusId,
  onSelectNucleus,
  onStatusMapChange,
  hideBuiltInList,
  hideSelectedSidebar,
  height,
}: MapViewPreventivosProps) {
  const mapRef = useRef<L.Map | null>(null);
  const hasFittedBounds = useRef(false);
  const [selectedNucleus, setSelectedNucleus] = useState<NucleoCentral | null>(null);
  const [showMobileModal, setShowMobileModal] = useState(false);
  const [nucleusStatus, setNucleusStatus] = useState<Record<string, NucleusStatus>>({});
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [internalStatusFilter, setInternalStatusFilter] = useState<'all' | 'green' | 'orange' | 'red'>('all');
  const statusFilter = statusFilterProp ?? internalStatusFilter;
  const setStatusFilter = (v: 'all' | 'green' | 'orange' | 'red') => setInternalStatusFilter(v);
  const isMobile = useIsMobile();

  // Fetch status data for all nucleos
  useEffect(() => {
    const fetchStatusData = async () => {
      const statusMap: Record<string, NucleusStatus> = {};

      for (const nucleus of nucleos) {
        // Fetch hydrants
        const { data: hydrants } = await supabase
          .from('hydrants')
          .select('id')
          .eq('nucleus_id', nucleus.id);

        // Fetch extinguishers
        const { data: extinguishers } = await supabase
          .from('fire_extinguishers')
          .select('expiration_date')
          .eq('nucleus_id', nucleus.id);

        // Fetch license data from nuclei table
        const { data: nucleiData } = await supabase
          .from('nuclei')
          .select('fire_department_license_valid_until')
          .eq('id', nucleus.id)
          .maybeSingle();

        // Calculate status
        const today = startOfDay(new Date());
        const twoMonthsFromNow = addDays(today, 60);
        
        let licenseStatus: 'valid' | 'expired' | 'expiring-soon' | null = null;
        if (nucleiData?.fire_department_license_valid_until) {
          const validUntil = startOfDay(parseISO(nucleiData.fire_department_license_valid_until));
          if (isBefore(validUntil, today)) {
            licenseStatus = 'expired';
          } else if (isBefore(validUntil, twoMonthsFromNow)) {
            licenseStatus = 'expiring-soon';
          } else {
            licenseStatus = 'valid';
          }
        }

        const expiredCount = (extinguishers || []).filter(ext => 
          isBefore(startOfDay(parseISO(ext.expiration_date)), today)
        ).length;

        const expiringSoonCount = (extinguishers || []).filter(ext => {
          const expDate = startOfDay(parseISO(ext.expiration_date));
          return !isBefore(expDate, today) && isBefore(expDate, twoMonthsFromNow);
        }).length;

        // Determine pin color
        const hasNoExtinguishers = (extinguishers?.length || 0) === 0;
        const hasNoLicense = !nucleiData?.fire_department_license_valid_until;
        let pinColor: 'green' | 'orange' | 'red' = 'green';
        if (expiredCount > 0 || licenseStatus === 'expired' || hasNoExtinguishers || hasNoLicense) {
          pinColor = 'red';
        } else if (expiringSoonCount > 0 || licenseStatus === 'expiring-soon') {
          pinColor = 'orange';
        }

        statusMap[nucleus.id] = {
          nucleusId: nucleus.id,
          hasHydrant: (hydrants?.length || 0) > 0,
          totalExtinguishers: extinguishers?.length || 0,
          expiredExtinguishers: expiredCount,
          expiringSoonExtinguishers: expiringSoonCount,
          licenseStatus,
          pinColor,
        };
      }

      setNucleusStatus(statusMap);
      setStatusLoaded(true);

      // Calculate summary
      if (onStatusLoaded) {
        const values = Object.values(statusMap);
        onStatusLoaded({
          regularizados: values.filter(s => s.pinColor === 'green').length,
          atencao: values.filter(s => s.pinColor === 'orange').length,
          urgente: values.filter(s => s.pinColor === 'red').length,
        });
      }

      if (onStatusMapChange) {
        const simple: Record<string, 'green' | 'orange' | 'red'> = {};
        for (const [id, s] of Object.entries(statusMap)) simple[id] = s.pinColor;
        onStatusMapChange(simple);
      }
    };

    if (nucleos.length > 0) {
      setStatusLoaded(false);
      fetchStatusData();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nucleos.map(n => n.id).sort().join(',')]);

  // Fit bounds once when nucleos are loaded
  useEffect(() => {
    if (!mapRef.current || hasFittedBounds.current) return;
    const validNucleos = nucleos.filter((n) => n.lat && n.lng);
    if (validNucleos.length === 0) return;

    const bounds = L.latLngBounds(validNucleos.map((n) => [n.lat!, n.lng!]));
    mapRef.current.fitBounds(bounds, { padding: [50, 50] });
    hasFittedBounds.current = true;
  }, [nucleos, nucleusStatus]);

  const handleMarkerClick = useCallback((nucleus: NucleoCentral) => {
    setSelectedNucleus(nucleus);
    onSelectNucleus?.(nucleus.id);
    if (isMobile) {
      setShowMobileModal(true);
    }
  }, [isMobile, onSelectNucleus]);

  // React to controlled selectedNucleusId: flyTo marker
  useEffect(() => {
    if (!selectedNucleusId || !mapRef.current) return;
    const n = nucleos.find((x) => x.id === selectedNucleusId);
    if (n?.lat && n.lng) {
      mapRef.current.flyTo([n.lat, n.lng], Math.max(mapRef.current.getZoom(), 9), { duration: 0.8 });
    }
  }, [selectedNucleusId, nucleos]);

  const matogrossoCenter: [number, number] = [-15.601411, -56.097892];

  const NucleusDetailsContent = ({ nucleus }: { nucleus: NucleoCentral }) => {
    const status = nucleusStatus[nucleus.id];

    return (
      <div className="space-y-4">
        <div>
          <div className="flex items-start gap-2">
            <MapPin className="h-4 w-4 text-muted-foreground mt-1" />
            <div>
              <p className="text-sm font-medium">Endereço</p>
              <p className="text-sm text-muted-foreground">{nucleus.endereco}</p>
              <p className="text-sm text-muted-foreground">{nucleus.cidade}</p>
            </div>
          </div>
        </div>

        {/* Status Information - Preventivos */}
        {status && (
          <div className="border rounded-lg p-3 space-y-2 bg-muted/30">
            {/* Hidrante */}
            <div className="flex items-center gap-2">
              <Droplets className={`h-4 w-4 ${status.hasHydrant ? 'text-blue-600' : 'text-muted-foreground'}`} />
              <span className={`text-sm ${!status.hasHydrant ? 'text-danger font-medium' : 'text-foreground'}`}>
                {status.hasHydrant ? `Hidrante` : 'Sem hidrante'}
              </span>
            </div>

            {/* Extintores */}
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm text-foreground">
                {status.totalExtinguishers} extintor(es)
              </span>
            </div>

            {/* Extintores Vencidos */}
            {status.expiredExtinguishers > 0 && (
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-danger" />
                <span className="text-sm text-danger font-medium">
                  {status.expiredExtinguishers} extintor(es) vencido(s)
                </span>
              </div>
            )}

            {/* Extintores Vencendo */}
            {status.expiringSoonExtinguishers > 0 && (
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-warning" />
                <span className="text-sm text-warning font-medium">
                  {status.expiringSoonExtinguishers} extintor(es) vencendo em 60 dias
                </span>
              </div>
            )}

            {/* Alvará */}
            <div className="flex items-center gap-2">
              {status.licenseStatus ? (
                <>
                  <Shield className={`h-4 w-4 ${status.licenseStatus === 'expired' ? 'text-danger' : status.licenseStatus === 'expiring-soon' ? 'text-warning' : 'text-success'}`} />
                  <span className={`text-sm font-medium ${status.licenseStatus === 'expired' ? 'text-danger' : status.licenseStatus === 'expiring-soon' ? 'text-warning' : 'text-foreground'}`}>
                    {status.licenseStatus === 'expired' ? 'Alvará vencido' : status.licenseStatus === 'expiring-soon' ? 'Alvará vencendo em breve' : 'Alvará válido'}
                  </span>
                </>
              ) : (
                <>
                  <Shield className="h-4 w-4 text-muted-foreground" />
                  <span className="text-sm text-danger font-medium">
                    Sem Alvará
                  </span>
                </>
              )}
            </div>
          </div>
        )}

        {nucleus.telefones && (
          <div>
            <div className="flex items-start gap-2">
              <Phone className="h-4 w-4 text-muted-foreground mt-1" />
              <div>
                <p className="text-sm font-medium">Telefones</p>
                <p className="text-sm text-muted-foreground">{nucleus.telefones}</p>
              </div>
            </div>
          </div>
        )}

        {nucleus.email && (
          <div>
            <div className="flex items-start gap-2">
              <Mail className="h-4 w-4 text-muted-foreground mt-1" />
              <div>
                <p className="text-sm font-medium">E-mail</p>
                <p className="text-sm text-muted-foreground">{nucleus.email}</p>
              </div>
            </div>
          </div>
        )}

        <Button
          onClick={() => onViewDetails(nucleus.id)}
          className="w-full"
        >
          Ver Detalhes
        </Button>
      </div>
    );
  };

  const validNucleos = nucleos.filter((n) => n.lat && n.lng);
  const filterNucleus = (n: NucleoCentral) => {
    if (statusFilter === 'all') return true;
    if (!statusLoaded) return true;
    return nucleusStatus[n.id]?.pinColor === statusFilter;
  };
  const visibleNucleos = validNucleos.filter(filterNucleus);
  const visibleListNucleos = nucleos.filter(filterNucleus);

  const showInternalFilterBar = statusFilterProp === undefined;

  return (
    <>
      {showInternalFilterBar && (
        <div className="flex items-center gap-3 mb-3 flex-wrap">
          <span className="text-sm text-muted-foreground">Filtrar por situação:</span>
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              size="sm"
              variant={statusFilter === 'all' ? 'secondary' : 'outline'}
              onClick={() => setStatusFilter('all')}
              className="h-8 gap-1.5"
            >
              Todos
            </Button>
            <Button
              type="button"
              size="sm"
              variant={statusFilter === 'green' ? 'secondary' : 'outline'}
              onClick={() => setStatusFilter('green')}
              className="h-8 gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-green-500" />
              Regularizados
            </Button>
            <Button
              type="button"
              size="sm"
              variant={statusFilter === 'orange' ? 'secondary' : 'outline'}
              onClick={() => setStatusFilter('orange')}
              className="h-8 gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-amber-500" />
              Vencendo
            </Button>
            <Button
              type="button"
              size="sm"
              variant={statusFilter === 'red' ? 'secondary' : 'outline'}
              onClick={() => setStatusFilter('red')}
              className="h-8 gap-1.5"
            >
              <span className="w-2 h-2 rounded-full bg-red-500" />
              Irregulares
            </Button>
          </div>
          {!statusLoaded && (
            <span className="text-xs text-muted-foreground">Carregando situações…</span>
          )}
        </div>
      )}
    <div className="relative w-full border rounded-lg overflow-hidden z-0" style={{ height: height ?? '600px' }}>
      <MapContainer
        center={matogrossoCenter}
        zoom={7}
        className="absolute inset-0 h-full w-full"
        ref={mapRef}
        zoomControl={true}
        scrollWheelZoom={true}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MarkerClusterGroup
          chunkedLoading
          spiderfyOnMaxZoom={true}
          showCoverageOnHover={false}
          zoomToBoundsOnClick={true}
          maxClusterRadius={50}
          iconCreateFunction={(cluster) => {
            const count = cluster.getChildCount();
            let size = 'small';
            if (count >= 10) size = 'large';
            else if (count >= 5) size = 'medium';

            return L.divIcon({
              html: `<div class="cluster-marker-prev cluster-prev-${size}"><span>${count}</span></div>`,
              className: 'custom-cluster-icon-prev',
              iconSize: size === 'large' ? [50, 50] : size === 'medium' ? [40, 40] : [30, 30],
            });
          }}
        >
          {visibleNucleos.map((nucleus) => {
            const status = nucleusStatus[nucleus.id];
            const pinColor: 'green' | 'orange' | 'red' | 'gray' = statusLoaded && status ? status.pinColor : 'gray';
            const icon = createPinIcon(pinColor);

            return (
              <Marker
                key={nucleus.id}
                position={[nucleus.lat!, nucleus.lng!]}
                icon={icon}
                eventHandlers={{
                  click: () => handleMarkerClick(nucleus),
                }}
              >
                <Tooltip
                  permanent={false}
                  direction="top"
                  offset={[0, -40]}
                  opacity={0.95}
                  className="prev-tooltip"
                >
                  <div className="p-2 min-w-[180px] bg-white border border-gray-200 rounded-lg shadow-lg">
                    <h3 className="font-semibold text-sm mb-1 text-gray-900 truncate">{nucleus.nome}</h3>
                    <p className="text-xs text-gray-500">{nucleus.cidade}</p>
                    {statusLoaded && status && (
                      <div className="mt-1 text-xs">
                        <span className={`font-medium ${status.pinColor === 'green' ? 'text-green-600' : status.pinColor === 'orange' ? 'text-amber-600' : 'text-red-600'}`}>
                          {status.pinColor === 'green' ? '✅ Regularizado' : status.pinColor === 'orange' ? '⚠️ Atenção' : '🔴 Irregular'}
                        </span>
                      </div>
                    )}
                    <p className="mt-1 text-xs text-gray-400">Clique para detalhes</p>
                  </div>
                </Tooltip>
              </Marker>
            );
          })}
        </MarkerClusterGroup>
      </MapContainer>

      {/* Cluster styles */}
      <style>{`
        .custom-cluster-icon-prev { background: transparent !important; border: none !important; }
        .cluster-marker-prev {
          background: rgba(59, 130, 246, 0.8);
          border: 3px solid white;
          border-radius: 50%;
          color: white;
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: bold;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3);
          transition: all 0.2s ease;
        }
        .cluster-marker-prev:hover { background: rgba(59, 130, 246, 1); transform: scale(1.1); }
        .cluster-prev-small { width: 30px; height: 30px; font-size: 12px; }
        .cluster-prev-medium { width: 40px; height: 40px; font-size: 14px; }
        .cluster-prev-large { width: 50px; height: 50px; font-size: 16px; }
        .prev-tooltip .leaflet-tooltip { background: transparent !important; border: none !important; box-shadow: none !important; padding: 0 !important; }
        .prev-tooltip .leaflet-tooltip:before { display: none !important; }
      `}</style>

      {/* Desktop Sidebar */}
      {!hideSelectedSidebar && !isMobile && selectedNucleus && (
        <div className="absolute top-4 left-4 w-80 bg-white rounded-lg shadow-lg border z-[1000]">
          <div className="p-4">
            <div className="flex items-start justify-between mb-4">
              <h3 className="font-semibold text-lg">{selectedNucleus.nome}</h3>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setSelectedNucleus(null)}
                className="h-6 w-6 p-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <NucleusDetailsContent nucleus={selectedNucleus} />
          </div>
        </div>
      )}

      {/* Desktop: Nucleus list sidebar */}
      {!hideBuiltInList && !isMobile && (
        <div className="absolute top-4 right-4 w-64 bg-white rounded-lg shadow-lg border max-h-[500px] overflow-y-auto z-[1000]">
          <div className="p-4">
            <h3 className="font-semibold text-sm mb-3">
              Lista de Núcleos ({visibleListNucleos.length})
            </h3>
            <div className="space-y-2">
              {visibleListNucleos.map((nucleus) => (
                <button
                  key={nucleus.id}
                  onClick={() => setSelectedNucleus(nucleus)}
                  className={`w-full text-left p-2 rounded text-xs hover:bg-muted transition-colors ${
                    selectedNucleus?.id === nucleus.id ? 'bg-primary/10 border-primary/20 border' : ''
                  }`}
                >
                  <div className="font-medium">{nucleus.nome}</div>
                  <div className="text-muted-foreground">{nucleus.cidade}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}


      {/* Mobile Modal */}
      {isMobile && selectedNucleus && showMobileModal && (
        <div className="fixed inset-0 bg-black/50 z-[1001] flex items-end justify-center p-4">
          <div className="bg-white rounded-t-lg w-full max-w-md max-h-[80vh] overflow-y-auto">
            <div className="p-4">
              <div className="flex items-start justify-between mb-4">
                <h3 className="font-semibold text-lg">{selectedNucleus.nome}</h3>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setShowMobileModal(false);
                    setSelectedNucleus(null);
                  }}
                  className="h-6 w-6 p-0"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <NucleusDetailsContent nucleus={selectedNucleus} />
            </div>
          </div>
        </div>
      )}
    </div>
    </>
  );
}
