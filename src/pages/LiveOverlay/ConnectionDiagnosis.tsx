import type { LiveStatus } from '@core/contracts/api';

/** Plain-language status of the game connection with the one thing to do next. */
export function ConnectionDiagnosis({ st }: { st: LiveStatus | undefined }) {
  if (!st) return null;
  const last = st.lastPacketAt ? ` Последний пакет: ${new Date(st.lastPacketAt).toLocaleTimeString('ru-RU')}.` : '';
  let tone = 'text-muted';
  let text: string;
  if (st.connected) {
    tone = 'text-success';
    text = `Данные от Dota 2 поступают.${last}`;
  } else if (st.packetsRejected > 0 && st.packetsAccepted === 0) {
    tone = 'text-warning';
    const culprit = st.otherConfigs.find((c) => c.sentRejected);
    text = culprit
      ? `Данные со старым ключом шлёт файл ${culprit.file}. Отключите его выше и перезапустите Dota 2.`
      : st.configWrittenAt
        ? 'Dota 2 всё ещё присылает данные со старым ключом: она не перезапускалась после записи файла. Закройте игру полностью (проверьте, что в Диспетчере задач нет dota2.exe) и запустите снова.'
        : 'Dota 2 присылает данные со старым ключом. Нажмите «Переустановить файл» и полностью перезапустите Dota 2.';
  } else if (!st.gameRunning) {
    text = `Dota 2 не запущена.${last}`;
  } else if (!st.configInstalled) {
    tone = 'text-warning';
    text = 'Dota 2 запущена, но файл интеграции не установлен. Установите его и перезапустите игру.';
  } else if (st.launchOptionActive === false) {
    tone = 'text-warning';
    text = 'Dota 2 запущена без параметра -gamestateintegration. Добавьте его в «Параметры запуска» Dota 2 в Steam и перезапустите игру.';
  } else {
    tone = 'text-warning';
    text =
      'Dota 2 запущена, но данных нет. Игра читает файл интеграции только при запуске: полностью закройте Dota 2 и запустите снова. Данные приходят в главном меню и в матче.' + last;
  }
  return (
    <p className={`mt-4 text-sm ${tone}`} role="status">
      {text}
    </p>
  );
}
