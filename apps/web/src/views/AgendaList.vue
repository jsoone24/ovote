<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { Agenda } from '@ovote/shared';
import Receipt from './Receipt.vue';
import { api } from '../api.js';
import { session } from '../services/session.js';
import { labels, localTime, phase, useClock } from '../services/agendaWindow.js';

const agendas = ref<Agenda[]>([]);
const error = ref(false);
const loading = ref(true);
const now = useClock();
const isTrustee = computed(() => session.voter.value?.role === 'trustee');
const rows = computed(() => agendas.value.map(agenda => ({
  agenda, state: phase(agenda, now.value),
})).sort((a, b) => {
  if (a.state === 'open' && b.state === 'open') return Date.parse(a.agenda.closeAt) - Date.parse(b.agenda.closeAt);
  return Number(b.state === 'open') - Number(a.state === 'open');
}));

async function load() {
  loading.value = true;
  error.value = false;
  try {
    agendas.value = (await api.listAgendas()).agendas;
  } catch {
    error.value = true;
  } finally {
    loading.value = false;
  }
}
onMounted(load);
</script>

<template>
  <section aria-labelledby="agendas-heading">
    <div class="list-heading">
      <h1 id="agendas-heading">Agendas</h1>
      <button :disabled="loading" @click="load">{{ error ? 'Retry' : 'Refresh' }}</button>
    </div>
    <p v-if="loading" role="status">Loading agendas…</p>
    <p v-else-if="error" class="error" role="alert">Couldn’t load agendas. Check your connection and retry.</p>
    <p v-else-if="!rows.length" class="muted">No agendas have been published yet.</p>
    <ul v-else class="agenda-list">
      <li v-for="{agenda, state} in rows" :key="agenda.id">
        <div class="agenda-copy">
          <strong :class="['phase', {ok: state === 'open'}]">{{ labels[state] }}</strong>
          <h2>{{ agenda.title }}</h2>
          <p v-if="agenda.description">{{ agenda.description }}</p>
          <p v-if="state !== 'invalid'" class="muted">
            <template v-if="state === 'upcoming' || state === 'draft'">
              Opens <time :datetime="agenda.openAt">{{ localTime(agenda.openAt) }}</time> ·
            </template>
            {{ state === 'closed' || state === 'ended' || state === 'tallied' ? 'Closed' : 'Closes' }}
            <time :datetime="agenda.closeAt">{{ localTime(agenda.closeAt) }}</time>
          </p>
          <details v-if="state !== 'draft'">
            <summary>Check a tracking code</summary>
            <Receipt :agenda-id="agenda.id" />
          </details>
        </div>
        <div v-if="state === 'open' || state === 'tallied' || (isTrustee && state === 'closed')" class="agenda-links">
          <RouterLink v-if="state === 'open'" class="vote-link"
            :to="{name:'agenda-vote', params:{id: agenda.id}}">
            {{ session.isLoggedIn.value ? 'Vote' : 'Sign in to vote' }}
          </RouterLink>
          <RouterLink v-if="state === 'tallied'" :to="{name:'agenda-result',params:{id:agenda.id}}">View results</RouterLink>
          <RouterLink v-if="isTrustee && (state === 'closed' || state === 'tallied')"
            :to="{name:'agenda-trustee',params:{id:agenda.id}}">Trustee tools</RouterLink>
        </div>
      </li>
    </ul>
  </section>
</template>
