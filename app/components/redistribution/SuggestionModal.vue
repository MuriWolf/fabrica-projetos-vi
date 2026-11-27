<template>
  <UModal
    v-model:open="open"
    :title="mode === 'accept' ? 'Confirmar transferência' : mode === 'reject' ? 'Recusar sugestão' : 'Revisar sugestão'"
    description="Confira o medicamento, o lote e os locais antes de decidir."
    :dismissible="!busy"
    :close="!busy"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <div v-if="suggestion" class="space-y-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 class="font-semibold text-gray-900">{{ medicineName }}</h3>
            <p class="text-sm text-gray-500">Lote {{ batchNumber }}</p>
          </div>
          <UBadge :label="suggestionStatusLabel(suggestion.status)" :color="suggestionStatusColor(suggestion.status)" variant="subtle" />
        </div>

        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg bg-gray-50 p-4">
          <div><dt class="text-sm text-gray-500">Origem</dt><dd class="font-medium text-gray-900 break-words">{{ fromName }}</dd></div>
          <div><dt class="text-sm text-gray-500">Destino</dt><dd class="font-medium text-gray-900 break-words">{{ toName }}</dd></div>
          <div><dt class="text-sm text-gray-500">Quantidade a transferir</dt><dd class="font-semibold text-gray-900">{{ number(suggestion.quantity) }} {{ unit || 'unidades' }}</dd></div>
          <div><dt class="text-sm text-gray-500">Validade do lote</dt><dd class="font-medium text-gray-900">{{ formatDateOnly(suggestion.expirationDate) }}</dd></div>
          <div><dt class="text-sm text-gray-500">Dias até vencer na análise</dt><dd class="text-gray-900">{{ suggestion.daysToExpiry }} dias</dd></div>
          <div><dt class="text-sm text-gray-500">Distância informada</dt><dd class="text-gray-900">{{ formatDistance(suggestion.distanceKm) }}</dd></div>
          <div class="sm:col-span-2"><dt class="text-sm text-gray-500">Perda projetada na origem</dt><dd class="text-gray-900">{{ number(suggestion.projectedWasteAtSource) }} {{ unit || 'unidades' }}</dd></div>
        </dl>
        <p class="text-sm text-gray-500">As projeções e os dias até o vencimento se referem à data da análise. Consulte a execução para verificar sua referência.</p>

        <UAlert
          v-if="mode === 'accept'"
          color="warning"
          variant="soft"
          icon="i-lucide-arrow-left-right"
          :title="isMock ? 'Transferência de demonstração' : 'Esta confirmação movimenta o estoque'"
          :description="isMock ? 'Apenas o estado desta sugestão fictícia será alterado. O estoque das outras telas não será modificado.' : 'O backend debitará a quantidade na origem, creditará no destino e registrará as duas movimentações. Confirme após conferir todos os dados.'"
        />

        <UForm v-if="mode === 'reject'" id="redistribution-reject-form" :state="{ reason }" @submit="submitRejection">
          <UFormField label="Motivo da recusa" name="reason" required help="Informe de 3 a 500 caracteres. O motivo será registrado para avaliar as recomendações.">
            <UTextarea v-model="reason" :rows="3" :maxlength="500" class="w-full" :disabled="busy" placeholder="Ex.: Transporte indisponível para essa rota." />
          </UFormField>
          <p class="text-sm text-gray-500 mt-1 text-right">{{ reason.trim().length }}/500</p>
        </UForm>

        <UAlert v-if="localError || error" color="error" variant="soft" icon="i-lucide-alert-circle" :title="localError || error || ''" role="alert" />

        <div v-if="suggestion.decidedAt || suggestion.decidedBy || suggestion.rejectionReason" class="text-sm space-y-2 border-t border-gray-100 pt-4">
          <p v-if="suggestion.decidedAt"><span class="text-gray-500">Decisão registrada:</span> {{ instant(suggestion.decidedAt) }}</p>
          <p v-if="suggestion.decidedBy" class="break-words"><span class="text-gray-500">Responsável:</span> {{ suggestion.decidedBy }}</p>
          <p v-if="suggestion.rejectionReason" class="break-words"><span class="text-gray-500">Motivo:</span> {{ suggestion.rejectionReason }}</p>
        </div>

        <details v-if="mode === 'details'" class="text-sm border-t border-gray-100 pt-4">
          <summary class="cursor-pointer text-gray-600 font-medium">Identificadores e execução</summary>
          <dl class="space-y-2 mt-3 text-gray-600">
            <div><dt>Medicamento</dt><dd class="font-mono break-all">{{ suggestion.medicineId }}</dd></div>
            <div><dt>Lote</dt><dd class="font-mono break-all">{{ suggestion.batchId }}</dd></div>
            <div><dt>Origem</dt><dd class="font-mono break-all">{{ suggestion.fromLocationId }}</dd></div>
            <div><dt>Destino</dt><dd class="font-mono break-all">{{ suggestion.toLocationId }}</dd></div>
            <div><dt>Sugestão</dt><dd class="font-mono break-all">{{ suggestion.id }}</dd></div>
            <div><dt>Execução</dt><dd class="font-mono break-all">{{ suggestion.runId }}</dd></div>
          </dl>
          <UButton color="neutral" variant="outline" icon="i-lucide-file-search" class="mt-4" :disabled="busy" @click="emit('run', suggestion.runId)">Consultar esta execução</UButton>
        </details>
      </div>
    </template>

    <template #footer>
      <div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end w-full">
        <UButton color="neutral" variant="ghost" :disabled="busy" @click="back">{{ mode === 'details' ? 'Fechar' : 'Voltar' }}</UButton>
        <template v-if="suggestion && canDecideSuggestion(suggestion) && !decisionBlocked">
          <template v-if="mode === 'details'">
            <UButton color="error" variant="soft" icon="i-lucide-x" :disabled="busy" @click="mode = 'reject'">Recusar</UButton>
            <UButton color="primary" icon="i-lucide-check" :disabled="busy" @click="mode = 'accept'">Aprovar remanejamento</UButton>
          </template>
          <UButton v-else-if="mode === 'accept'" color="primary" :loading="busy" :disabled="busy" @click="emit('accept', suggestion.id)">{{ isMock ? 'Confirmar no modo demonstração' : 'Confirmar transferência' }}</UButton>
          <UButton v-else type="submit" form="redistribution-reject-form" color="error" :loading="busy" :disabled="busy || reason.trim().length < 3 || reason.trim().length > 500">Registrar recusa</UButton>
        </template>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import type { RedistributionSuggestion } from '~/types/redistribution'
import { canDecideSuggestion, formatDateOnly, formatDistance, suggestionStatusColor, suggestionStatusLabel, validateRejectionReason } from '~/utils/redistribution'

const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{
  suggestion: RedistributionSuggestion | null
  medicineName: string
  batchNumber: string
  fromName: string
  toName: string
  unit: string
  busy: boolean
  decisionBlocked: boolean
  isMock: boolean
  error: string | null
}>()
const emit = defineEmits<{ accept: [id: string]; reject: [id: string, reason: string]; run: [id: string] }>()
const mode = ref<'details' | 'accept' | 'reject'>('details')
const reason = ref('')
const localError = ref('')
const number = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)
const instant = (value: string) => new Date(value).toLocaleString('pt-BR')

watch(open, (value) => {
  if (value) { mode.value = 'details'; reason.value = ''; localError.value = '' }
})

function back() {
  if (mode.value === 'details') open.value = false
  else { mode.value = 'details'; localError.value = '' }
}

function submitRejection() {
  if (!props.suggestion || props.busy) return
  localError.value = ''
  try {
    emit('reject', props.suggestion.id, validateRejectionReason(reason.value))
  } catch (error) {
    localError.value = error instanceof Error ? error.message : 'Informe um motivo válido.'
  }
}
</script>
