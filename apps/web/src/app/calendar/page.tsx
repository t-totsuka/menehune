// 月のカレンダー（準備中）。後続の spec が自分の画面に置き換える (7.11)
import { PendingPage } from '../../components/shell/PendingPage';
import { pendingMetadata } from '../../components/shell/pending-metadata';

export const generateMetadata = () => pendingMetadata('screen.calendar-month.title');

export default function CalendarPage() {
  return <PendingPage titleKey="screen.calendar-month.title" />;
}
