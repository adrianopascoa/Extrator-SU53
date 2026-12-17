import { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Play,
  Search,
  ShieldAlert,
  Table2,
  Terminal,
  Trash2,
} from 'lucide-react';
import {
  executeGrcTest,
  exportGrcResultToExcel,
  GRC_TESTS,
  GrcTestDefinition,
  GrcTestRunResult,
  parseExcelFile,
  ParsedWorkbook,
} from '../utils/grcMonitoringEngine';

type GrcOutputMode = 'table' | 'console';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function GrcMonitoringView() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const resultSectionRef = useRef<HTMLDivElement | null>(null);

  const [workbookData, setWorkbookData] = useState<ParsedWorkbook | null>(null);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [selectedTestId, setSelectedTestId] = useState<string | null>(null);
  const [testSearch, setTestSearch] = useState('');
  const [onlyConfigured, setOnlyConfigured] = useState(false);

  const [runResult, setRunResult] = useState<GrcTestRunResult | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [outputMode, setOutputMode] = useState<GrcOutputMode>('table');
  const [rowSearch, setRowSearch] = useState('');
  const [copiedNotice, setCopiedNotice] = useState(false);

  const sheetSet = useMemo(
    () => new Set(workbookData?.sheetNames ?? []),
    [workbookData]
  );

  const selectedTest = useMemo(
    () => (selectedTestId ? GRC_TESTS.find((t) => t.id === selectedTestId) ?? null : null),
    [selectedTestId]
  );

  const filteredTests = useMemo(() => {
    const query = testSearch.trim().toLowerCase();
    return GRC_TESTS.filter((t) => {
      if (onlyConfigured && !t.configured) return false;
      if (!query) return true;
      return (
        t.code.toLowerCase().includes(query) ||
        t.title.toLowerCase().includes(query) ||
        t.description.toLowerCase().includes(query) ||
        t.requiredSheets.some((s) => s.toLowerCase().includes(query))
      );
    });
  }, [testSearch, onlyConfigured]);

  const executeSelectedTest = useCallback(
    (testId: string, wb: ParsedWorkbook | null) => {
      setSelectedTestId(testId);
      setRunError(null);
      setRowSearch('');

      const testDef = GRC_TESTS.find((t) => t.id === testId);
      if (!testDef) return;

      if (!testDef.configured) {
        setRunResult({
          testId: testDef.id,
          testTitle: testDef.fullTitle,
          sheetNamesFound: wb?.sheetNames ?? [],
          summary: 'Este teste ainda não foi configurado.',
          textReport: 'Este teste ainda não foi configurado.',
          columns: [],
          rows: [],
          totalFindings: 0,
          executedAt: new Date().toLocaleString('pt-BR'),
        });
        return;
      }

      if (!wb) {
        setRunResult(null);
        return;
      }

      try {
        const res = executeGrcTest(testId, wb);
        setRunResult(res);
      } catch (err) {
        setRunResult(null);
        setRunError(err instanceof Error ? err.message : 'Erro ao processar a planilha.');
      }
    },
    []
  );

  const handleLoadExcelFile = useCallback(
    async (file: File | undefined | null) => {
      if (!file) return;
      const lower = file.name.toLowerCase();
      if (!/\.(xlsx|xls|xlsm|xlsb|csv)$/i.test(lower)) {
        setFileError('Formato inválido. Selecione uma planilha Excel (.xlsx, .xls, .xlsm).');
        return;
      }

      setIsLoadingFile(true);
      setFileError(null);
      setRunError(null);

      try {
        const parsed = await parseExcelFile(file);
        setWorkbookData(parsed);
        if (selectedTestId) {
          executeSelectedTest(selectedTestId, parsed);
        }
      } catch (err) {
        setFileError(
          err instanceof Error ? err.message : 'Não foi possível ler o arquivo Excel.'
        );
      } finally {
        setIsLoadingFile(false);
      }
    },
    [executeSelectedTest, selectedTestId]
  );

  const handleRunTest = useCallback(
    (test: GrcTestDefinition) => {
      executeSelectedTest(test.id, workbookData);
      if (workbookData || !test.configured) {
        setTimeout(() => {
          resultSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }, 60);
      }
    },
    [executeSelectedTest, workbookData]
  );

  const filteredRows = useMemo(() => {
    if (!runResult || runResult.rows.length === 0) return [];
    const query = rowSearch.trim().toLowerCase();
    if (!query) return runResult.rows;
    return runResult.rows.filter((row) =>
      Object.values(row).some((val) => String(val).toLowerCase().includes(query))
    );
  }, [runResult, rowSearch]);

  const handleCopyText = useCallback(async () => {
    if (!runResult?.textReport) return;
    try {
      await navigator.clipboard.writeText(runResult.textReport);
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }, [runResult]);

  const handleDownloadTxt = useCallback(() => {
    if (!runResult) return;
    const blob = new Blob([runResult.textReport], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `monitoramento_grc_${runResult.testId}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }, [runResult]);

  const handleExportExcel = useCallback(() => {
    if (!runResult || !workbookData) return;
    exportGrcResultToExcel(runResult, workbookData.fileName);
  }, [runResult, workbookData]);

  const handleClearWorkbook = useCallback(() => {
    setWorkbookData(null);
    setRunResult(null);
    setRunError(null);
    setFileError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, []);

  const configuredCount = useMemo(
    () => GRC_TESTS.filter((t) => t.configured).length,
    []
  );

  return (
    <main className="flex-grow max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Cabeçalho da Seção */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-1">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-sap-700 dark:text-sky-400 flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-sap-600 dark:text-sky-400" aria-hidden="true" />
            <span className="font-semibold">SAP GRC &amp; Governança de Acessos</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
            Monitoramento GRC
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Execute os {configuredCount} testes de auditoria sobre planilhas SAP (ZBO103, ZBO104, ZBO108, AGR_USERS, USR05, AGR_DEFINE, SUIM e SAP) localmente no navegador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300 shadow-2xs">
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>{configuredCount} regras ativas</span>
          </span>
        </div>
      </div>

      {/* Seção 01: Planilha + Seleção de Testes */}
      <section className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-lg bg-sap-500 text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 shadow-xs"
            >
              01
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                Planilha Base e Bateria de Testes GRC
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                Carregue a planilha Excel uma vez e clique em qualquer teste para processar instantaneamente.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.xlsm,.xlsb"
              className="hidden"
              onChange={(e) => {
                void handleLoadExcelFile(e.target.files?.[0]);
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isLoadingFile}
              className="min-h-[40px] px-4 py-2 bg-sap-500 hover:bg-sap-600 disabled:opacity-60 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors inline-flex items-center gap-2"
            >
              <FolderOpen className="w-4 h-4" aria-hidden="true" />
              <span>
                {isLoadingFile
                  ? 'Lendo planilha...'
                  : workbookData
                  ? 'Trocar Planilha'
                  : 'Selecionar Planilha (.xlsx / .xls)'}
              </span>
            </button>
            {workbookData && (
              <button
                type="button"
                onClick={handleClearWorkbook}
                className="min-h-[40px] px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Limpar</span>
              </button>
            )}
          </div>
        </div>

        {/* Dropzone / Status do arquivo */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            void handleLoadExcelFile(e.dataTransfer.files?.[0]);
          }}
          className={`rounded-xl border-2 border-dashed p-4 transition-colors ${
            isDragging
              ? 'border-sap-500 bg-sap-50/70 dark:bg-sap-900/20'
              : workbookData
              ? 'border-emerald-300/80 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20'
              : 'border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40'
          }`}
        >
          {workbookData ? (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2
                  className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {workbookData.fileName}
                    </span>
                    <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      ({formatBytes(workbookData.fileSize)})
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                      Abas detectadas:
                    </span>
                    {workbookData.sheetNames.map((sheet) => (
                      <span
                        key={sheet}
                        className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-mono text-slate-700 dark:text-slate-300"
                      >
                        {sheet}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center text-center py-3 cursor-pointer"
            >
              <FileSpreadsheet
                className="w-8 h-8 text-slate-400 dark:text-slate-500 mb-2"
                aria-hidden="true"
              />
              <p className="text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200">
                Arraste a planilha Excel aqui ou clique para selecionar
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                Suporta arquivos <span className="font-mono">.xlsx</span>,{' '}
                <span className="font-mono">.xls</span> e{' '}
                <span className="font-mono">.xlsm</span> com processamento 100% local
              </p>
            </div>
          )}
        </div>

        {fileError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-3 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{fileError}</span>
          </div>
        )}

        {/* Filtros da lista de testes */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={testSearch}
              onChange={(e) => setTestSearch(e.target.value)}
              placeholder="Buscar teste por código, nome ou aba (ex: ZBO108, SAP_ALL)..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sap-500"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={onlyConfigured}
              onChange={(e) => setOnlyConfigured(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-sap-600 focus:ring-sap-500"
            />
            <span>Ocultar testes não configurados</span>
          </label>
        </div>

        {/* Grid dos 19 Testes */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredTests.map((test) => {
            const isSelected = selectedTestId === test.id;
            const hasAllSheets =
              workbookData !== null &&
              test.configured &&
              test.requiredSheets.every((s) => sheetSet.has(s));

            return (
              <button
                key={test.id}
                type="button"
                onClick={() => handleRunTest(test)}
                className={`text-left rounded-xl border p-3.5 transition-all flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-sap-500 bg-sap-50/70 dark:bg-sap-900/25 ring-1 ring-sap-500/40'
                    : test.configured
                    ? 'border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-sap-400 dark:hover:border-sky-600'
                    : 'border-slate-200/60 dark:border-slate-800/60 bg-slate-50/70 dark:bg-slate-900/40 opacity-75'
                }`}
              >
                <div className="space-y-1.5 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-semibold text-sap-700 dark:text-sky-400">
                      {test.code}
                    </span>
                    {!test.configured ? (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        Não configurado
                      </span>
                    ) : isSelected && workbookData ? (
                      hasAllSheets ? (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                          Pronto
                        </span>
                      ) : (
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
                          Aba ausente
                        </span>
                      )
                    ) : null}
                  </div>
                  <h3 className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                    {test.title}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {test.description}
                  </p>
                </div>

                {test.requiredSheets.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-1">
                    {test.requiredSheets.map((sheet) => {
                      const present = workbookData ? sheetSet.has(sheet) : false;
                      return (
                        <span
                          key={sheet}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                            isSelected && workbookData
                              ? present
                                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                                : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {sheet}
                        </span>
                      );
                    })}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Seção 02: Painel de Resultado */}
      <section
        ref={resultSectionRef}
        className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <span
              aria-hidden="true"
              className="w-9 h-9 rounded-lg bg-slate-900 dark:bg-slate-800 text-white font-mono text-xs font-bold flex items-center justify-center shrink-0 shadow-xs"
            >
              02
            </span>
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                {selectedTest ? selectedTest.fullTitle : 'Resultado do Teste'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                {runResult
                  ? runResult.summary
                  : !selectedTest
                  ? 'Clique em qualquer teste na Seção 01 para executar e visualizar o diagnóstico.'
                  : workbookData
                  ? 'Clique no botão Executar ou em um card acima para visualizar o diagnóstico.'
                  : 'Selecione uma planilha Excel na Seção 01 para executar este teste.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => selectedTest && executeSelectedTest(selectedTest.id, workbookData)}
              disabled={!selectedTest || (!workbookData && selectedTest.configured)}
              className="min-h-[38px] px-3.5 py-1.5 bg-sap-500 hover:bg-sap-600 disabled:opacity-50 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors inline-flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Executar</span>
            </button>

            {runResult && (
              <>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setOutputMode('table')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      outputMode === 'table'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Tabela</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOutputMode('console')}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      outputMode === 'console'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Texto</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyText()}
                  className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{copiedNotice ? 'Copiado!' : 'Copiar'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleDownloadTxt}
                  className="min-h-[38px] px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>.TXT</span>
                </button>

                {workbookData && (
                  <button
                    type="button"
                    onClick={handleExportExcel}
                    className="min-h-[38px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Excel</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>

        {runError && (
          <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs sm:text-sm text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold">Não foi possível executar este teste na planilha selecionada</p>
              <p className="mt-1 opacity-90">{runError}</p>
            </div>
          </div>
        )}

        {!runError && !runResult && (
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-8 text-center space-y-2">
            <FileSpreadsheet
              className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Aguardando planilha para análise
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Nenhum dado sai do navegador: todas as abas SAP são lidas e cruzadas localmente na memória.
            </p>
          </div>
        )}

        {!runError && runResult && (
          <div className="space-y-3">
            {outputMode === 'table' && runResult.rows.length > 0 ? (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="relative flex-1 max-w-sm">
                    <Search
                      className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={rowSearch}
                      onChange={(e) => setRowSearch(e.target.value)}
                      placeholder="Filtrar resultados na tabela..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sap-500"
                    />
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    Exibindo {filteredRows.length} de {runResult.rows.length} linha(s)
                  </span>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-[460px] overflow-y-auto">
                  <table className="min-w-full divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/90 sticky top-0 z-10">
                      <tr>
                        <th className="px-3 py-2.5 text-left font-semibold text-slate-500 dark:text-slate-400 w-12">
                          #
                        </th>
                        {runResult.columns.map((col) => (
                          <th
                            key={col}
                            className="px-3 py-2.5 text-left font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap"
                          >
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 bg-white dark:bg-slate-900">
                      {filteredRows.map((row, idx) => (
                        <tr
                          key={idx}
                          className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                        >
                          <td className="px-3 py-2 font-mono text-slate-400 dark:text-slate-500">
                            {idx + 1}
                          </td>
                          {runResult.columns.map((col) => (
                            <td
                              key={col}
                              className="px-3 py-2 text-slate-700 dark:text-slate-200 font-mono text-[11px] whitespace-nowrap"
                            >
                              {String(row[col] ?? '')}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <pre className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 p-4 text-xs font-mono leading-relaxed overflow-x-auto max-h-[460px] overflow-y-auto whitespace-pre-wrap">
                {runResult.textReport}
              </pre>
            )}
          </div>
        )}
      </section>
    </main>
  );
}

export default GrcMonitoringView;
