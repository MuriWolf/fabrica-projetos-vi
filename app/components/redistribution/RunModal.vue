<template>
  <UModal
    v-model:open="open"
    title="Gerar sugestões de remanejamento"
    description="Configure a análise ou deixe os campos vazios para usar os padrões do modelo."
    :dismissible="!busy"
    :close="!busy"
    :ui="{ content: 'sm:max-w-2xl' }"
  >
    <template #body>
      <UAlert
        color="warning"
        variant="soft"
        icon="i-lucide-refresh-cw"
        title="As sugestões pendentes anteriores serão substituídas"
        description="Uma análise concluída substitui todas as propostas ainda não decididas, inclusive de outras execuções. Transferências já confirmadas são preservadas."
        class="mb-5"
      />

      <UForm id="redistribution-run-form" :state="form" class="space-y-5" @submit="submit">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <UFormField
            label="Data de referência"
            name="asOf"
            :help="isMock ? 'Os exemplos usam 26/10/2026. Vazio mantém a referência do histórico.' : 'Vazio: o modelo define a referência a partir do histórico.'"
          >
            <UInput v-model="form.asOf" type="date" class="w-full" :disabled="busy" />
          </UFormField>

          <UFormField label="Prazo de transporte (dias)" name="leadTimeDays" help="De 0 a 30 dias. Padrão do modelo: 2.">
            <UInput v-model="form.leadTimeDays" type="number" min="0" max="30" step="1" placeholder="Padrão do modelo" class="w-full" :disabled="busy" />
          </UFormField>

          <UFormField label="Validade mínima (dias)" name="minShelfLifeDays" help="De 0 a 365 dias. Padrão do modelo: 7.">
            <UInput v-model="form.minShelfLifeDays" type="number" min="0" max="365" step="1" placeholder="Padrão do modelo" class="w-full" :disabled="busy" />
          </UFormField>

          <UFormField label="Quantidade mínima por sugestão" name="minTransferQty" help="De 1 a 100.000, na unidade do medicamento.">
            <UInput v-model="form.minTransferQty" type="number" min="1" max="100000" step="1" placeholder="Padrão do modelo: 1" class="w-full" :disabled="busy" />
          </UFormField>
        </div>

        <details class="rounded-lg border border-gray-200 p-4">
          <summary class="cursor-pointer font-medium text-gray-700">Parâmetros avançados</summary>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
            <UFormField label="Conservadorismo da origem" name="donorDemandZ" help="De 0 a 3. Valores maiores reservam mais estoque na origem.">
              <UInput v-model="form.donorDemandZ" type="number" min="0" max="3" step="any" placeholder="Padrão do modelo: 0" class="w-full" :disabled="busy" />
            </UFormField>
            <UFormField label="Margem de demanda do destino" name="receiverDemandZ" help="De 0 a 3. Valores maiores consideram mais demanda no destino.">
              <UInput v-model="form.receiverDemandZ" type="number" min="0" max="3" step="any" placeholder="Padrão do modelo: 0" class="w-full" :disabled="busy" />
            </UFormField>
            <UFormField label="Distância máxima (km)" name="maxDistanceKm" help="De 0,1 a 100.000 km. Vazio: sem limite." class="sm:col-span-2">
              <UInput v-model="form.maxDistanceKm" type="number" min="0.1" max="100000" step="any" placeholder="Sem limite" class="w-full" :disabled="busy" />
            </UFormField>
          </div>
          <p class="text-sm text-gray-500 mt-3">O limite de distância depende de coordenadas disponíveis. Sem elas, a análise utiliza proximidade por CEP.</p>
        </details>

        <UAlert v-if="validationError || error" color="error" variant="soft" icon="i-lucide-alert-circle" :title="validationError || error || ''" role="alert" />
        <p v-if="busy" class="text-sm text-gray-600" role="status" aria-live="polite">Analisando o histórico e os estoques. Isso pode levar alguns minutos; aguarde a conclusão.</p>
        <p v-else class="text-sm text-gray-500">A análise cria sugestões para revisão. Cada transferência precisa ser confirmada individualmente.</p>
      </UForm>
    </template>

    <template #footer>
      <div class="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end w-full">
        <UButton color="neutral" variant="ghost" :disabled="busy" @click="open = false">Cancelar</UButton>
        <UButton type="submit" form="redistribution-run-form" icon="i-lucide-sparkles" :loading="busy" :disabled="busy">Gerar sugestões</UButton>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import type { RedistributionRunRequest } from '~/types/redistribution'
import { buildRunRequest } from '~/utils/redistribution'

const open = defineModel<boolean>('open', { default: false })
defineProps<{ busy: boolean; isMock: boolean; error: string | null }>()
const emit = defineEmits<{ submit: [request: RedistributionRunRequest] }>()
const validationError = ref('')
const form = reactive({
  asOf: '',
  leadTimeDays: '',
  minShelfLifeDays: '',
  minTransferQty: '',
  donorDemandZ: '',
  receiverDemandZ: '',
  maxDistanceKm: ''
})

watch(open, () => { validationError.value = '' })

function submit() {
  validationError.value = ''
  try {
    emit('submit', buildRunRequest(form))
  } catch (error) {
    validationError.value = error instanceof Error ? error.message : 'Revise os parâmetros da análise.'
  }
}
</script>
