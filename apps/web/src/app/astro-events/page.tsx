// 天文現象（準備中）。後続の spec が自分の画面に置き換える (7.11)
import { PendingPage } from '../../components/shell/PendingPage';
import { pendingMetadata } from '../../components/shell/pending-metadata';

export const generateMetadata = () => pendingMetadata('screen.astro-events.title');

export default function AstroEventsPage() {
  return <PendingPage titleKey="screen.astro-events.title" />;
}
