import { useMemo } from 'react';
import { useHeroes } from '@/lib/queries';
import { Select } from './ui';

export function HeroPicker({
  value,
  onChange,
  allowAll,
  id,
  label = 'Герой',
}: {
  value: number | null;
  onChange: (id: number | null) => void;
  allowAll?: boolean;
  id: string;
  label?: string;
}) {
  const { data: heroes } = useHeroes();
  const sorted = useMemo(() => [...(heroes ?? [])].sort((a, b) => a.localizedName.localeCompare(b.localizedName)), [heroes]);
  return (
    <Select
      id={id}
      aria-label={label}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
      className="min-w-[180px]"
    >
      {allowAll ? <option value="">Все герои</option> : <option value="" disabled>Выберите героя</option>}
      {sorted.map((h) => (
        <option key={h.id} value={h.id}>
          {h.localizedName}
        </option>
      ))}
    </Select>
  );
}
