<script setup lang="ts">
import Receipt from './Receipt.vue';
import { onBeforeRouteLeave } from 'vue-router';
import type { Ballot } from '@ovote/shared';
import { computed, onMounted, onUnmounted, ref } from 'vue';
import type { Agenda } from '@ovote/shared';
import { api } from '../api.js';
import { session } from '../services/session.js';
import { buildBallot, encryptBallot, obtainCredential, type EncryptedChoice, type PreparedCredential } from '../services/voting.js';

import { phase, localTime, labels, useClock } from '../services/agendaWindow.js';

const now = useClock();
const props = defineProps<{ id: string }>();

const agenda = ref<Agenda | null>(null);
const error = ref('');
const busy = ref(false);
const selection = ref<string>('');
const credential = ref<PreparedCredential | null>(null);
const choices = ref<EncryptedChoice[]>([]);
const stage = ref<'pick' | 'audit-or-cast' | 'unknown' | 'done'>('pick');
const auditReveal = ref<string>('');
const castId = ref('');

onMounted(async () => {
  try {
    agenda.value = await api.getAgenda(props.id);
  } catch (e) {
    error.value = (e as Error).message;
  }
});

const state = computed(() => agenda.value && phase(agenda.value, now.value));
const options = computed(() => agenda.value?.options ?? []);

async function prepareBallot(): Promise<void> {
  if (!session.isLoggedIn.value) {
    error.value = 'please sign in first';
    return;
  }
  if (busy.value || !agenda.value || phase(agenda.value, Date.now()) !== 'open' || !selection.value) return;
  busy.value = true;
  error.value = '';
  try {
    if (!credential.value) {
      credential.value = await obtainCredential(agenda.value);
    }
    choices.value = encryptBallot(agenda.value, selection.value);
    auditReveal.value = '';
    stage.value = 'audit-or-cast';
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

function auditBallot(): void {
  // Benaloh audit: reveal randomness locally, then voter must re-encrypt.
  // The audited ballot is discarded and MUST NOT be submitted. Only a human
  // looking at this screen can verify honesty — that is the whole point.
  const reveal = choices.value.map((c) => ({
    optionId: c.optionId,
    chosen: c.chosen,
    randomness: c.randomness.toString(16),
  }));
  auditReveal.value = JSON.stringify(reveal, null, 2);
  choices.value = [];
  stage.value = 'pick';
}

let pending: Ballot | undefined;
function mustStay() {
  return stage.value !== 'done' && (busy.value || !!credential.value);
}
function warn(event: BeforeUnloadEvent) {
  if (mustStay()) {
    event.preventDefault();
    event.returnValue = true;
  }
}
onMounted(() => window.addEventListener('beforeunload', warn));
onUnmounted(() => window.removeEventListener('beforeunload', warn));
onBeforeRouteLeave(() => !mustStay() || window.confirm('Leaving loses the one-time credential. You may be unable to vote again. Leave anyway?'));

function recorded(id: string) {
  if (id !== pending?.id) return;
  castId.value = id;
  stage.value = 'done';
  credential.value = null;
  pending = undefined;
  choices.value = [];
  selection.value = '';
  error.value = '';
}

async function castBallot(): Promise<void> {
  if (busy.value || !agenda.value || phase(agenda.value, Date.now()) !== 'open' || !credential.value) return;
  busy.value = true;
  error.value = '';
  try {
    pending ??= buildBallot(agenda.value, crypto.randomUUID(), choices.value, credential.value);
    castId.value = pending.id;
    const res = await api.castBallot(pending);
    if (res.id !== pending.id || res.status !== 'recorded') throw new Error('Unexpected receipt');
    recorded(res.id);
  } catch (e) {
    if (pending) stage.value = 'unknown';
    else error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="!agenda" class="panel">
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else class="muted">loading…</p>
  </div>

  <div v-else class="panel">
    <h1>{{ agenda.title }}</h1>
    <p class="muted">{{ agenda.description }}</p>

    <div v-if="stage === 'unknown'">
      <h2>Submission unconfirmed</h2>
      <p role="alert">Keep this code and check the board. If the problem persists, contact the organizer. Do not prepare another ballot.</p>
      <Receipt v-if="!busy" :agenda-id="id" :initial="castId" @found="recorded" />
      <button v-if="state === 'open'" :disabled="busy" @click="castBallot">{{ busy ? 'Submitting…' : 'Retry the same ballot' }}</button>
    </div>
    <div v-else-if="stage !== 'done' && state && state !== 'open'" role="status">
      <p>{{ labels[state] }}</p>
      <RouterLink :to="{ name: 'agendas' }">Back to agendas</RouterLink>
    </div>
    <div v-else-if="stage === 'pick'">
      <p>Closes {{ localTime(agenda.closeAt) }}</p>
      <p v-if="auditReveal" class="ok">
        This ballot was discarded. Review the values below privately. Prepare a fresh ballot to vote.
      </p>
      <pre v-if="auditReveal" style="white-space: pre-wrap">{{ auditReveal }}</pre>

      <p>After preparing, keep this tab open until you submit. Your voting credential can only be issued once.</p>
      <h3>Choose one option</h3>
      <div v-for="opt in options" :key="opt.id" class="option-row">
        <input
          :id="opt.id"
          v-model="selection"
          :disabled="busy"
          type="radio"
          name="choice"
          :value="opt.id"
          style="width: auto"
        />
        <label :for="opt.id" style="margin: 0">{{ opt.label }}</label>
      </div>
      <div class="actions">
        <button class="primary" :disabled="busy || !selection" @click="prepareBallot">
          {{ busy ? 'Preparing…' : 'Prepare encrypted ballot' }}
        </button>
      </div>
    </div>

    <div v-else-if="stage === 'audit-or-cast'">
      <p>Your choice <strong>{{ options.find(o => o.id === selection)?.label }}</strong></p>
      <h3>Ready to submit?</h3>
      <p class="muted">
        Cast to submit your vote. Auditing reveals your selection and discards this ballot. You will need to prepare a new one.
      </p>
      <div class="actions">
        <button class="primary" :disabled="busy" @click="castBallot">{{ busy ? 'Submitting…' : 'Cast ballot' }}</button>
        <button :disabled="busy" @click="auditBallot">Audit and discard</button>
      </div>
    </div>

    <div v-else-if="stage === 'done'">
      <h2 role="status">Ballot recorded</h2>
      <p>Save this tracking code privately. You can check it again from the agenda list.</p>
      <Receipt :agenda-id="id" :initial="castId" />
      <RouterLink :to="{ name: 'agendas' }">back to agendas</RouterLink>
    </div>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>
