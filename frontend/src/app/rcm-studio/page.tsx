import { AppShell } from '@/components/layout/AppShell';
import RcmWorkspace from '@/components/rcm/RcmWorkspace';

export default function RcmStudioPage() {
  return (
    <AppShell activeHref="/rcm-studio" fullWidth>
      <RcmWorkspace />
    </AppShell>
  );
}
