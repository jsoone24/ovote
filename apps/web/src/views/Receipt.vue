<script setup lang="ts">
import { ref } from 'vue';
import { api } from '../api.js';

const props = defineProps<{ agendaId: string; initial?: string }>();
const code = ref(props.initial ?? '');
const busy = ref(false);
const status = ref('');
const emit = defineEmits<{ found: [id: string] }>();

async function check() {
  if (busy.value || !code.value.trim()) return;
  busy.value = true;
  status.value = '';
  try {
    // Compare locally. Never include the code in a URL, log or search request.
    const { ballots } = await api.listBallots(props.agendaId);
    const match = ballots.find(b => b.agendaId === props.agendaId && b.id === code.value.trim());
    if (match) {
      status.value = 'This code appears on the bulletin board. This check confirms the ID only.';
      emit('found', match.id);
    } else {
      status.value = 'Not found on this board yet. Check the code and agenda, then check again before taking further action.';
    }
  } catch {
    status.value = 'Could not reach the board. Your submission status is unknown. Please check again.';
  } finally {
    busy.value = false;
  }
}
</script>
<template>
  <form @submit.prevent="check">
    <label>Tracking code
      <input v-model="code" :readonly="!!initial" :disabled="busy" required autocomplete="off"
        spellcheck="false" @input="status = ''" />
    </label>
    <div class="actions">
      <button type="submit" :disabled="busy || !code.trim()">{{ busy ? 'Checking…' : 'Check bulletin board' }}</button>
    </div>
    <p role="status">{{ status }}</p>
  </form>
</template>
