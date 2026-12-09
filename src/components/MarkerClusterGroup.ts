import * as ClusterModule from 'react-leaflet-cluster';

// react-leaflet-cluster é CommonJS: dependendo do empacotador, o import padrão
// chega como o componente ou como um objeto { default: componente }.
// Desembrulha até encontrar o componente renderizável.
const unwrap = (mod: any): any => {
  let current = mod;
  for (let i = 0; i < 3; i++) {
    if (typeof current === 'function' || current?.$$typeof) return current;
    if (current?.default == null) break;
    current = current.default;
  }
  return current;
};

const MarkerClusterGroup = unwrap(ClusterModule) as typeof import('react-leaflet-cluster').default;

export default MarkerClusterGroup;
