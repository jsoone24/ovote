<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api.js';
import { session } from '../services/session.js';

const email = ref('');
const code = ref('');
const sent = ref(false);
const error = ref('');
const busy = ref(false);
const field = ref<HTMLInputElement>();
const router = useRouter();
const route = useRoute();

async function submit() {
  if (busy.value || !email.value || (sent.value && !/^\d{6}$/.test(code.value))) return;
  error.value = '';
  busy.value = true;
  try {
    if (!sent.value) {
      await api.requestOtp(email.value);
      sent.value = true;
    } else {
      const res = await api.verifyOtp(email.value, code.value);
      session.set({ token: res.sessionToken, voter: res.voter });
      const id = route.query.agenda;
      await router.replace(typeof id === 'string' && id
        ? {name:'agenda-vote', params:{id}} : {name:'agendas'});
    }
  } catch {
    error.value = sent.value ? 'Couldn’t verify the code. Check all six digits or request another code.'
      : 'Couldn’t send a code. Check your email address and connection.';
  } finally {
    busy.value = false;
    await nextTick();
    field.value?.focus();
  }
}

async function back() {
  sent.value = false;
  code.value = '';
  error.value = '';
  await nextTick();
  field.value?.focus();
}
</script>

<template>
  <form class="panel sign-in" @submit.prevent="submit">
    <h1>{{ sent ? 'Check your email' : 'Sign in' }}</h1>
    <p v-if="sent">Enter the code sent to <strong>{{ email }}</strong>.</p>
    <p v-else>Use the email address registered with your organization.</p>
    <div v-if="!sent" class="field">
      <label for="email">Email address</label>
      <input id="email" ref="field" v-model.trim="email" type="email" autocomplete="email" required :disabled="busy" />
    </div>
    <div v-else class="field">
      <label for="code">Six-digit code</label>
      <input id="code" ref="field" v-model="code" inputmode="numeric" autocomplete="one-time-code"
        pattern="[0-9]{6}" maxlength="6" required :disabled="busy" />
    </div>
    <p v-if="error" role="alert" class="error">{{ error }}</p>
    <div class="actions">
      <button class="primary" type="submit" :disabled="busy">
        {{ sent ? (busy ? 'Verifying…' : 'Verify code') : (busy ? 'Sending…' : 'Send code') }}
      </button>
      <button v-if="sent" type="button" :disabled="busy" @click="back">Start over</button>
    </div>
  </form>
</template>
