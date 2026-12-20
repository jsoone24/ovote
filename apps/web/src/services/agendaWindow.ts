import { onMounted, onUnmounted, ref } from 'vue';
import type { Agenda } from '@ovote/shared';

type WindowFields = Pick<Agenda, 'status' | 'openAt' | 'closeAt'>;

// Display only. The API checks its own clock and the current agenda status.
export function phase(agenda: WindowFields, now: number): keyof typeof labels {
  if (agenda.status !== 'open') return agenda.status;
  const start = Date.parse(agenda.openAt);
  const end = Date.parse(agenda.closeAt);
  if (!(start < end)) return 'invalid';
  if (now < start) return 'upcoming';
  return now < end ? 'open' : 'ended';
}

export const labels = {
  draft: 'Draft', upcoming: 'Scheduled', open: 'Voting open',
  ended: 'Voting ended', closed: 'Awaiting results', tallied: 'Results ready',
  invalid: 'Schedule unavailable',
};

const format = new Intl.DateTimeFormat(undefined, {
  year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
});
export function localTime(value: string) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? format.format(ms) : 'Unavailable';
}

export function useClock() {
  const now = ref(Date.now());
  const tick = () => { now.value = Date.now(); };
  let timer: number;
  onMounted(() => {
    timer = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
  });
  onUnmounted(() => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
  });
  return now;
}
