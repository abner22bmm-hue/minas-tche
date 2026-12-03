import { Suspense } from 'react';
import { DashboardClient } from '@/components/DashboardClient';
import { DashboardSkeleton } from '@/components/ui/StateFeedback';

export default function HomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardClient />
    </Suspense>
  );
}
