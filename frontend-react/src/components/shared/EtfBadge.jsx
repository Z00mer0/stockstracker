import { Badge } from '../ui';
import { etfInfo } from '../../utils/etf.js';

// Znacznik „ETF” przy symbolu; przy akcjach nic. type: rodzaj ze źródła kursu („ETF”), jeśli znany.
export default function EtfBadge({ symbol, name, type }) {
  return etfInfo(symbol, name, type) ? <Badge tone="info" className="!px-1 !py-0 !text-[10px] leading-4">ETF</Badge> : null;
}
