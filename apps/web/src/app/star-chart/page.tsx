// 星図（準備中）。後続の spec が自分の画面に置き換える (7.11)
import { PendingPage } from '../../components/shell/PendingPage';
import { pendingMetadata } from '../../components/shell/pending-metadata';

export const generateMetadata = () => pendingMetadata('screen.star-chart.title');

export default function StarChartPage() {
  return <PendingPage titleKey="screen.star-chart.title" />;
}
