<template>
  <div class="mb-6">
    <div class="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
      <div>
        <h1 class="text-2xl font-bold text-gray-900">Remanejamento de Medicamentos</h1>
        <p class="text-gray-500">Revise sugestões de transferência com base na previsão de demanda</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UButton color="neutral" variant="outline" icon="i-lucide-refresh-cw" :loading="loading" :disabled="busy" @click="refreshPage">Atualizar</UButton>
        <UButton color="neutral" variant="outline" icon="i-lucide-file-search" :disabled="busy" @click="openLookup">Consultar execução</UButton>
        <UButton color="primary" icon="i-lucide-sparkles" :loading="generating" :disabled="busy || needsReconciliation" @click="openGeneration">Gerar sugestões</UButton>
      </div>
    </div>
  </div>

  <UAlert
    v-if="isMock"
    color="info"
    variant="soft"
    icon="i-lucide-flask-conical"
    title="Modo de demonstração"
    description="Sugestões fictícias para revisar a interface. As decisões ficam nesta sessão, são reiniciadas ao recarregar e não alteram o estoque das outras telas. Referência dos exemplos: 26/10/2026."
    class="mb-4"
  />

  <UAlert
    v-if="needsReconciliation"
    color="warning"
    variant="soft"
    icon="i-lucide-refresh-cw"
    title="Confira o resultado da última operação"
    description="A resposta não pôde ser confirmada. Use Atualizar para consultar as sugestões registradas antes de gerar outra análise ou registrar uma decisão."
    class="mb-4"
    role="alert"
  />

  <UCard class="mb-6">
    <div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div class="flex items-start gap-3 min-w-0">
        <div class="w-10 h-10 rounded-lg bg-primary-50 border border-primary-100 flex items-center justify-center shrink-0">
          <UIcon name="i-lucide-brain-circuit" class="w-5 h-5 text-primary-600" />
        </div>
        <div class="min-w-0">
          <p class="font-medium text-gray-900">Modelo disponível</p>
          <p v-if="modelLoading && !model" class="text-sm text-gray-500" role="status">Consultando informações do modelo…</p>
          <div v-else-if="model" class="flex flex-wrap items-center gap-2 mt-1">
            <UBadge :label="tierLabel(model.servingTier)" :color="model.servingTier === 'lgbm' ? 'primary' : 'neutral'" variant="subtle" />
            <span class="text-sm text-gray-500 break-all">{{ model.modelVersion }}</span>
          </div>
          <p v-else class="text-sm text-gray-500">Informações indisponíveis no momento.</p>
        </div>
      </div>
      <UButton v-if="model" color="neutral" variant="ghost" icon="i-lucide-info" @click="showModel = true">Sobre o modelo</UButton>
      <UButton v-else color="neutral" variant="outline" :loading="modelLoading" @click="loadModel">Consultar novamente</UButton>
    </div>
    <UAlert v-if="modelError" color="warning" variant="soft" :title="modelError" description="Você pode continuar consultando as sugestões já registradas." class="mt-4" />
  </UCard>

  <template v-if="visibleRun">
    <div class="flex flex-wrap items-start justify-between gap-3 mb-4">
      <div>
        <h2 class="text-lg font-semibold text-gray-900">Análise de {{ formatDateOnly(visibleRun.asOf) }}</h2>
        <p class="text-sm text-gray-500">Horizonte de {{ visibleRun.horizonWeeks }} semanas · {{ tierLabel(visibleRun.servingTier) }} · {{ visibleRun.modelVersion }}</p>
      </div>
      <UBadge :label="visibleRun.status === 0 ? 'Análise concluída' : visibleRun.status === 1 ? 'Análise com falha' : 'Estado desconhecido'" :color="visibleRun.status === 0 ? 'success' : 'warning'" variant="subtle" />
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-4">
      <UCard class="bg-yellow-50/50">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-lg bg-yellow-100 border border-yellow-200 flex items-center justify-center shrink-0"><UIcon name="i-lucide-package-search" class="w-5 h-5 text-yellow-600" /></div>
          <div><p class="text-sm text-gray-500">Quantidade em risco</p><p class="text-2xl font-bold text-gray-900">{{ number(visibleRun.unitsAtRisk) }}</p></div>
        </div>
      </UCard>
      <UCard class="bg-green-50/50">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-lg bg-green-100 border border-green-200 flex items-center justify-center shrink-0"><UIcon name="i-lucide-shield-check" class="w-5 h-5 text-green-600" /></div>
          <div><p class="text-sm text-gray-500">Aproveitamento potencial</p><p class="text-2xl font-bold text-gray-900">{{ number(visibleRun.unitsRescued) }}</p></div>
        </div>
      </UCard>
      <UCard class="bg-orange-50/50">
        <div class="flex items-center gap-3">
          <div class="w-10 h-10 rounded-lg bg-orange-100 border border-orange-200 flex items-center justify-center shrink-0"><UIcon name="i-lucide-package-x" class="w-5 h-5 text-orange-600" /></div>
          <div><p class="text-sm text-gray-500">Perda residual projetada</p><p class="text-2xl font-bold text-gray-900">{{ number(visibleRun.residualWasteUnits) }}</p></div>
        </div>
      </UCard>
    </div>
    <p class="text-sm text-gray-500 mb-4">Projeções da análise, nas unidades de estoque do catálogo. O aproveitamento potencial depende da confirmação das sugestões.</p>

    <UAlert
      v-if="visibleRun.alreadyExpiredBatches || visibleRun.noForecastPairs"
      color="warning"
      variant="soft"
      icon="i-lucide-info"
      title="Itens que precisam de atenção"
      :description="`${visibleRun.alreadyExpiredBatches} lote(s) já vencido(s) na análise e ${visibleRun.noForecastPairs} combinação(ões) sem previsão. Esses itens não representam transferências concluídas.`"
      class="mb-4"
    />
    <UAlert v-for="(warning, index) in visibleRun.warnings" :key="`${visibleRun.id}-${index}`" color="warning" variant="soft" icon="i-lucide-triangle-alert" :title="warning" class="mb-3" />
    <p class="text-sm text-gray-500 mb-6 break-all">Execução {{ visibleRun.id }} · registrada em {{ instant(visibleRun.createdAt) }}</p>
  </template>

  <UCard class="mb-6">
    <div class="flex flex-col gap-4 lg:flex-row">
      <UInput v-model="filters.search" placeholder="Buscar medicamento, lote ou local..." icon="i-lucide-search" class="flex-1" aria-label="Buscar sugestão por medicamento, lote ou local" />
      <USelect v-model="filters.status" :items="statusOptions" class="lg:w-52" aria-label="Filtrar sugestões por situação" :disabled="busy" />
      <UButton color="warning" :disabled="!hasFilters || busy" @click="resetFilters">Limpar filtros</UButton>
    </div>
    <div v-if="selectedRunId" class="flex flex-wrap items-center gap-2 mt-3 text-sm text-gray-500">
      <span class="break-all">Filtro de execução: {{ selectedRunId }}</span>
      <UButton color="neutral" variant="ghost" size="sm" :disabled="busy" @click="clearRun">Ver outras execuções</UButton>
    </div>
  </UCard>

  <UCard>
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <h2 class="text-lg font-semibold text-gray-900">Sugestões de remanejamento</h2>
      <UBadge color="neutral" variant="subtle" :label="`${suggestions.length} carregadas`" />
    </div>

    <UAlert v-if="routeError || error" color="error" variant="soft" icon="i-lucide-alert-circle" :title="routeError || error || ''" class="mb-4" role="alert" />
    <UAlert v-if="catalogWarning" color="warning" variant="soft" icon="i-lucide-info" :title="catalogWarning" description="Os identificadores continuam disponíveis nos detalhes para conferência." class="mb-4" />
    <UAlert v-if="listMayBeTruncated" color="warning" variant="soft" icon="i-lucide-list-filter" title="A consulta pode ter sido limitada a 500 sugestões" description="A API não informa o total nem oferece páginas adicionais. Use a situação ou o identificador da execução para restringir a consulta; a busca por texto considera apenas os registros carregados." class="mb-4" />

    <div v-if="loading" class="py-2" aria-label="Carregando sugestões" role="status"><TableSkeleton :rows="5" :columns="7" /></div>
    <div v-else-if="filteredRows.length === 0" class="text-center py-12">
      <UIcon :name="routeError || error ? 'i-lucide-cloud-off' : 'i-lucide-clipboard-check'" class="w-12 h-12 text-gray-300 mx-auto mb-3" />
      <p class="font-medium text-gray-700">{{ routeError || error ? 'Não foi possível carregar esta consulta' : 'Nenhuma sugestão encontrada' }}</p>
      <p class="text-sm text-gray-500 mt-1">{{ routeError || error ? 'Revise a mensagem acima e atualize a consulta.' : hasFilters ? 'Revise os filtros ou consulte outra execução.' : 'Gere uma análise para verificar oportunidades de remanejamento.' }}</p>
    </div>

    <UTable v-else :data="paginated" :columns="columns" caption="Sugestões de remanejamento de medicamentos" class="max-h-[32rem]">
      <template #medicineName-cell="{ row }">
        <p class="font-medium text-gray-900 whitespace-normal min-w-40">{{ row.original.medicineName }}</p>
        <p class="text-sm text-gray-500">Lote {{ row.original.batchNumber }}</p>
      </template>
      <template #route-cell="{ row }">
        <div class="min-w-44 max-w-64 whitespace-normal">
          <p class="text-sm text-gray-500">Origem: <span class="text-gray-700">{{ row.original.fromName }}</span></p>
          <p class="text-sm text-gray-500 mt-1">Destino: <span class="text-gray-700">{{ row.original.toName }}</span></p>
        </div>
      </template>
      <template #quantity-cell="{ row }"><span class="font-medium">{{ number(row.original.quantity) }}</span><span class="text-sm text-gray-500 ml-1">{{ medicineUnit(row.original.medicineId) || 'unidades' }}</span></template>
      <template #expirationDate-cell="{ row }">
        <p>{{ formatDateOnly(row.original.expirationDate) }}</p>
        <p class="text-sm text-gray-500">{{ row.original.daysToExpiry }} dias na análise</p>
      </template>
      <template #distanceKm-cell="{ row }">{{ formatDistance(row.original.distanceKm) }}</template>
      <template #status-cell="{ row }"><UBadge :label="suggestionStatusLabel(row.original.status)" :color="suggestionStatusColor(row.original.status)" variant="subtle" /></template>
      <template #actions-cell="{ row }"><UButton color="primary" variant="soft" size="sm" icon="i-lucide-eye" :disabled="busy" :aria-label="`Revisar sugestão de ${row.original.medicineName}, lote ${row.original.batchNumber}`" @click="review(row.original)">Revisar</UButton></template>
    </UTable>

    <div v-if="filteredRows.length > 0" class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mt-4 pt-4 border-t border-gray-100">
      <p class="text-sm text-gray-500">Mostrando {{ from }} a {{ to }} de {{ filteredRows.length }} sugestões nesta consulta</p>
      <UPagination v-model:page="page" :total="filteredRows.length" :items-per-page="pageSize" :sibling-count="1" show-edges />
    </div>
  </UCard>

  <RedistributionRunModal v-model:open="showGeneration" :busy="generating" :is-mock="isMock" :error="generationError" @submit="generate" />
  <RedistributionSuggestionModal
    v-model:open="showSuggestion"
    :suggestion="selectedSuggestion"
    :medicine-name="selectedSuggestion ? medicineName(selectedSuggestion.medicineId) : ''"
    :batch-number="selectedSuggestion ? batchNumber(selectedSuggestion.batchId) : ''"
    :from-name="selectedSuggestion ? locationName(selectedSuggestion.fromLocationId, selectedSuggestion.fromLocationKind) : ''"
    :to-name="selectedSuggestion ? locationName(selectedSuggestion.toLocationId, selectedSuggestion.toLocationKind) : ''"
    :unit="selectedSuggestion ? medicineUnit(selectedSuggestion.medicineId) : ''"
    :busy="!!decidingId"
    :decision-blocked="needsReconciliation"
    :is-mock="isMock"
    :error="decisionError"
    @accept="accept"
    @reject="reject"
    @run="consultSuggestionRun"
  />

  <UModal v-model:open="showLookup" title="Consultar execução" description="Informe o identificador de uma análise já registrada." :dismissible="!loading" :close="!loading">
    <template #body>
      <UForm id="redistribution-lookup-form" :state="{ lookupId }" @submit="lookupRun">
        <UFormField label="Identificador da execução" name="lookupId" required help="O identificador está nos detalhes de qualquer sugestão ou no resultado da análise.">
          <UInput v-model="lookupId" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" class="w-full" :disabled="loading" />
        </UFormField>
        <UAlert v-if="lookupError" color="error" variant="soft" :title="lookupError" class="mt-4" role="alert" />
      </UForm>
    </template>
    <template #footer><div class="flex justify-end gap-3 w-full"><UButton color="neutral" variant="ghost" :disabled="loading" @click="showLookup = false">Cancelar</UButton><UButton type="submit" form="redistribution-lookup-form" :loading="loading" :disabled="loading || !lookupId.trim()">Consultar</UButton></div></template>
  </UModal>

  <UModal v-model:open="showModel" title="Informações do modelo" description="Metadados do modelo atualmente disponível para novas análises.">
    <template #body>
      <dl v-if="model" class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div class="sm:col-span-2"><dt class="text-sm text-gray-500">Versão</dt><dd class="break-all font-medium">{{ model.modelVersion }}</dd></div>
        <div><dt class="text-sm text-gray-500">Método em uso</dt><dd>{{ tierLabel(model.servingTier) }}</dd></div>
        <div><dt class="text-sm text-gray-500">Última semana do treinamento</dt><dd>{{ formatDateOnly(model.lastTrainWeek) }}</dd></div>
        <div><dt class="text-sm text-gray-500">Séries acompanhadas</dt><dd>{{ number(model.seriesCount) }}</dd></div>
        <div><dt class="text-sm text-gray-500">Semanas de histórico</dt><dd>{{ model.weeksOfHistory }}</dd></div>
        <div class="sm:col-span-2"><dt class="text-sm text-gray-500">Treinamento registrado</dt><dd>{{ instant(model.trainedAt) }}</dd></div>
        <div class="sm:col-span-2"><dt class="text-sm text-gray-500">Cobertura do limite de previsão p90</dt><dd>{{ model.coverageQ90 === null ? 'Não informada' : percent(model.coverageQ90) }}</dd><p class="text-sm text-gray-500 mt-1">Proporção observada no backtest em que a demanda ficou dentro do limite p90. Essa métrica não expressa a confiança de cada sugestão.</p></div>
        <div v-if="model.availableVersions.length" class="sm:col-span-2"><dt class="text-sm text-gray-500">Versões disponíveis</dt><dd class="break-words">{{ model.availableVersions.join(', ') }}</dd></div>
      </dl>
    </template>
    <template #footer><UButton color="neutral" variant="outline" @click="showModel = false">Fechar</UButton></template>
  </UModal>
</template>

<script setup lang="ts">
import type { TableColumn } from '@nuxt/ui'
import type { RedistributionRunRequest, RedistributionSuggestion } from '~/types/redistribution'
import { formatDateOnly, formatDistance, isGuid, RedistributionError, suggestionStatusColor, suggestionStatusLabel } from '~/utils/redistribution'

definePageMeta({ layout: 'protected' })
useHead({ title: 'Remanejamento ML · Gestor de Medicamentos' })

interface SuggestionRow extends RedistributionSuggestion { medicineName: string; batchNumber: string; fromName: string; toName: string }
const route = useRoute()
const router = useRouter()
const toast = useToast()
const {
  suggestions, currentRun, model, loading, modelLoading, generating, decidingId,
  error, modelError, catalogWarning, isMock, listMayBeTruncated,
  needsReconciliation, reconcile,
  loadSuggestions, loadRun, loadModel, loadCatalogs, generateRun, acceptSuggestion,
  rejectSuggestion, medicineName, batchNumber, locationName, medicineUnit
} = useRedistribution()

const filters = reactive({ search: '', status: 'all' })
const statusOptions = [
  { label: 'Todas as situações', value: 'all' },
  { label: 'Pendentes', value: '0' },
  { label: 'Aceitas', value: '1' },
  { label: 'Recusadas', value: '2' },
  { label: 'Substituídas', value: '3' }
]
const columns: TableColumn<SuggestionRow>[] = [
  { accessorKey: 'medicineName', header: 'Medicamento / Lote' },
  { id: 'route', header: 'Origem e destino' },
  { accessorKey: 'quantity', header: 'Quantidade' },
  { accessorKey: 'expirationDate', header: 'Validade' },
  { accessorKey: 'distanceKm', header: 'Distância' },
  { accessorKey: 'status', header: 'Situação' },
  { id: 'actions', header: 'Ações' }
]

const selectedRunId = computed(() => typeof route.query.runId === 'string' ? route.query.runId : '')
const routeError = computed(() => selectedRunId.value && !isGuid(selectedRunId.value) ? 'O identificador da execução na URL é inválido. Limpe os filtros para continuar.' : '')
const visibleRun = computed(() => currentRun.value?.id === selectedRunId.value ? currentRun.value : null)
const busy = computed(() => loading.value || generating.value || !!decidingId.value)
const hasFilters = computed(() => !!filters.search || filters.status !== 'all' || !!selectedRunId.value)
const rows = computed<SuggestionRow[]>(() => suggestions.value.map(suggestion => ({
  ...suggestion,
  medicineName: medicineName(suggestion.medicineId),
  batchNumber: batchNumber(suggestion.batchId),
  fromName: locationName(suggestion.fromLocationId, suggestion.fromLocationKind),
  toName: locationName(suggestion.toLocationId, suggestion.toLocationKind)
})))
const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const filteredRows = computed(() => {
  if (routeError.value) return []
  const term = searchable(filters.search.trim())
  // A failed lookup must never display another execution's rows under the new URL.
  const selected = rows.value.filter(row =>
    (!selectedRunId.value || row.runId === selectedRunId.value)
    && (filters.status === 'all' || row.status === Number(filters.status))
  )
  return term ? selected.filter(row => searchable([row.medicineName, row.batchNumber, row.fromName, row.toName, row.id, row.medicineId, row.batchId, row.fromLocationId, row.toLocationId].join(' ')).includes(term)) : selected
})
const { page, pageSize, from, to, paginated } = usePagination(filteredRows, 10)
const number = (value: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value)
const percent = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 }).format(value)
const instant = (value: string) => {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? date.toLocaleString('pt-BR') : '—'
}
const tierLabel = (tier: string) => tier === 'lgbm' ? 'Modelo de ML' : tier === 'baseline' ? 'Estimativa estatística' : 'Método não identificado'

const showGeneration = ref(false)
const generationError = ref<string | null>(null)
const showSuggestion = ref(false)
const selectedSnapshot = ref<RedistributionSuggestion | null>(null)
const selectedSuggestion = computed(() => suggestions.value.find(item => item.id === selectedSnapshot.value?.id) || currentRun.value?.suggestions.find(item => item.id === selectedSnapshot.value?.id) || selectedSnapshot.value)
const decisionError = ref<string | null>(null)
const showLookup = ref(false)
const lookupId = ref('')
const lookupError = ref('')
const showModel = ref(false)
let selectionRequest = 0

async function loadSelection(forceRun = false) {
  const request = ++selectionRequest
  if (routeError.value) return
  const runId = selectedRunId.value || undefined
  if (runId && (forceRun || currentRun.value?.id !== runId)) {
    const run = await loadRun(runId)
    if (!run || request !== selectionRequest) return
  } else if (!runId) {
    currentRun.value = null
  }
  await loadSuggestions(filters.status === 'all' ? undefined : Number(filters.status), runId)
}

async function refreshPage() {
  if (generating.value || decidingId.value) return
  if (needsReconciliation.value) {
    const reconciled = await reconcile()
    if (reconciled) { filters.search = ''; filters.status = 'all'; await clearRun() }
    await Promise.allSettled([loadModel(), loadCatalogs()])
    return
  }
  await Promise.allSettled([loadSelection(true), loadModel(), loadCatalogs()])
}

function openGeneration() { generationError.value = null; showGeneration.value = true }
function openLookup() { lookupId.value = selectedRunId.value; lookupError.value = ''; showLookup.value = true }
function review(suggestion: RedistributionSuggestion) { selectedSnapshot.value = suggestion; decisionError.value = null; showSuggestion.value = true }

async function clearRun() { await router.replace({ query: { ...route.query, runId: undefined } }) }
async function resetFilters() { filters.search = ''; filters.status = 'all'; if (selectedRunId.value) await clearRun() }
async function consultSuggestionRun(id: string) { showSuggestion.value = false; await router.replace({ query: { ...route.query, runId: id } }) }

async function lookupRun() {
  const id = lookupId.value.trim()
  if (!isGuid(id)) { lookupError.value = 'Informe um identificador de execução válido (UUID).'; return }
  lookupError.value = ''
  const run = await loadRun(id)
  if (!run) { lookupError.value = error.value || 'Não foi possível consultar a execução.'; return }
  showLookup.value = false
  const sameRun = selectedRunId.value === run.id
  await router.replace({ query: { ...route.query, runId: run.id } })
  // Reopening the same run does not trigger the route watcher.
  if (sameRun) await loadSuggestions(filters.status === 'all' ? undefined : Number(filters.status), run.id)
}

async function generate(request: RedistributionRunRequest) {
  if (generating.value || decidingId.value) return
  generationError.value = null
  try {
    const run = await generateRun(request)
    showGeneration.value = false
    filters.search = ''
    filters.status = 'all'
    toast.add({ title: 'Análise concluída', description: 'Revise as sugestões antes de confirmar qualquer transferência.', color: 'success' })
    await router.replace({ query: { ...route.query, runId: run.id } })
  } catch (failure) {
    generationError.value = failure instanceof Error ? failure.message : 'Não foi possível gerar sugestões.'
    if (failure instanceof RedistributionError && failure.uncertainResult) {
      showGeneration.value = false
      toast.add({ title: 'Atualize as sugestões antes de gerar novamente', description: generationError.value, color: 'warning', duration: 12000 })
    }
  }
}

async function decide(action: () => Promise<RedistributionSuggestion>, accepted: boolean) {
  if (decidingId.value || generating.value) return
  decisionError.value = null
  try {
    await action()
    showSuggestion.value = false
    toast.add({
      title: accepted ? (isMock.value ? 'Sugestão aceita na demonstração' : 'Transferência confirmada') : 'Sugestão recusada',
      description: accepted ? (isMock.value ? 'O estoque das outras telas permanece independente destes exemplos.' : 'Os estoques e as movimentações foram atualizados pelo backend.') : 'O motivo foi registrado com a decisão.',
      color: 'success'
    })
  } catch (failure) {
    decisionError.value = failure instanceof Error ? failure.message : 'Não foi possível registrar a decisão.'
    if (failure instanceof RedistributionError && (failure.status === 409 || failure.status === 404 || failure.uncertainResult)) {
      showSuggestion.value = false
      toast.add({ title: 'Confira o estado atualizado antes de decidir novamente', description: decisionError.value, color: 'warning', duration: 12000 })
    }
  }
}
const accept = (id: string) => decide(() => acceptSuggestion(id), true)
const reject = (id: string, reason: string) => decide(() => rejectSuggestion(id, reason), false)

watch(() => filters.search, () => { page.value = 1 })
watch([() => filters.status, selectedRunId], () => { page.value = 1; void loadSelection() })
onMounted(() => { void refreshPage() })
</script>
