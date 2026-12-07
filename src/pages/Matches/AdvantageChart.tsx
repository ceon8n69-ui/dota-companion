import { LineChart } from '@/components/LineChart';

/** Team gold lead per minute (positive = the player's team ahead). */
export function AdvantageChart({ values }: { values: number[] }) {
  return (
    <LineChart
      label="Преимущество по золоту по минутам"
      points={values.map((y, x) => ({ x, y }))}
      baseline={0}
      formatX={(x) => `${Math.round(x)} мин`}
      formatY={(v) => `${v > 0 ? '+' : ''}${Math.round(v / 100) / 10}k`}
    />
  );
}
