'use client';

import { useParams } from 'next/navigation';
import { EditQuotation } from '@/components/business/quotation-builder';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <EditQuotation id={id} area="dealer" />;
}
