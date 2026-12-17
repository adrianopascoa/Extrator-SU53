import * as XLSX from 'xlsx';

export interface GrcTestDefinition {
  id: string;
  code: string;
  title: string;
  fullTitle: string;
  description: string;
  requiredSheets: string[];
  configured: boolean;
}

export interface GrcResultRow {
  [key: string]: string | number;
}

export interface GrcTestRunResult {
  testId: string;
  testTitle: string;
  sheetNamesFound: string[];
  summary: string;
  textReport: string;
  columns: string[];
  rows: GrcResultRow[];
  totalFindings: number;
  executedAt: string;
}

export interface ParsedWorkbook {
  fileName: string;
  fileSize: number;
  sheetNames: string[];
  workbook: XLSX.WorkBook;
}

interface SheetData {
  columns: string[];
  rows: string[][];
}

const EXCLUDED_ROLE_PREFIXES = [
  'ZF:AP_APROV',
  'ZF:AP_APROVADOR_',
  'ZF:CP_',
  'ZF:GP_GERAL_PADRAO',
  'ZF:GP_GERAL_PADRAO_FIREFIGHTER',
];

const EXCLUDED_ROLE_TERMS = ['INVENT', 'DEBUG', 'TEMP'];

const EMPTY_LOGIN_MARKERS = new Set(['', '#N/D', 'N/D', 'NAN']);

const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

export function sanitizeSpreadsheetCell(value: string): string {
  if (!value) return value;
  return FORMULA_PREFIX_REGEX.test(value) ? `'${value}` : value;
}

export const GRC_TESTS: GrcTestDefinition[] = [
  {
    id: 'teste-01',
    code: 'Teste 01',
    title: 'Inativos ZBO103 x ZBO104',
    fullTitle: 'Teste 01 - Inativos ZBO103 x ZBO104',
    description: 'Identifica identidades inativas (Situação = I) na ZBO103 que ainda possuem status diferente de #N/D na ZBO104.',
    requiredSheets: ['ZBO103', 'ZBO104'],
    configured: true,
  },
  {
    id: 'teste-02',
    code: 'Teste 02',
    title: 'Usuários sem Gestor',
    fullTitle: 'Teste 02 - Usuários sem Gestor',
    description: 'Lista usuários ativos na AGR_USERS sem Id.Gestor preenchido (excluindo aposentados e afastados).',
    requiredSheets: ['AGR_USERS'],
    configured: true,
  },
  {
    id: 'teste-03',
    code: 'Teste 03',
    title: 'Validação Parâmetro ZGERENTE',
    fullTitle: 'Teste 03 - Validação Parâmetro ZGERENTE',
    description: 'Cruza AGR_USERS com USR05 verificando ausência ou valor vazio no parâmetro ZGERENTE.',
    requiredSheets: ['AGR_USERS', 'USR05'],
    configured: true,
  },
  {
    id: 'teste-04',
    code: 'Teste 04',
    title: 'ZBO108 sem cadastro na AGR_USERS',
    fullTitle: 'Teste 04 - ZBO108 sem cadastro na AGR_USERS',
    description: 'Verifica logins presentes na ZBO108 que não foram encontrados na aba AGR_USERS.',
    requiredSheets: ['ZBO108', 'AGR_USERS'],
    configured: true,
  },
  {
    id: 'teste-05',
    code: 'Teste 05',
    title: 'Ativo na AGR ausente/inativo na ZBOT104',
    fullTitle: 'Teste 05 - Usuário Ativo na AGR porém ausente ou inativo na ZBOT104',
    description: 'Identifica usuários da AGR_USERS cujo login não consta na aba ZBO108.',
    requiredSheets: ['AGR_USERS', 'ZBO108'],
    configured: true,
  },
  {
    id: 'teste-06',
    code: 'Teste 06',
    title: 'Terceiros > 90 dias ou indeterminado',
    fullTitle: 'Teste 06 - Terceiros com perfis de acessos superiores a 90 dias',
    description: 'Aponta acessos de terceiros vencidos há mais de 90 dias ou com validade indeterminada (31/12/9999).',
    requiredSheets: ['AGR_USERS', 'ZBO108'],
    configured: true,
  },
  {
    id: 'teste-07',
    code: 'Teste 07',
    title: 'Ativo na AGR ausente/inativo na ZBOT104',
    fullTitle: 'Teste 07 - Usuário Ativo na AGR porém ausente ou inativo na ZBOT104',
    description: 'Validação cruzada de logins ativos da AGR_USERS frente à ZBO108.',
    requiredSheets: ['AGR_USERS', 'ZBO108'],
    configured: true,
  },
  {
    id: 'teste-08',
    code: 'Teste 08',
    title: 'Dois perfis funcionais ativos',
    fullTitle: 'Teste 08 - Dois perfis funcionais ativos',
    description: 'Detecta usuários com 2 ou mais perfis funcionais ativos na AGR_USERS (excluindo aprovadores, TEMP/DEBUG/INVENT e contas técnicas).',
    requiredSheets: ['AGR_USERS'],
    configured: true,
  },
  {
    id: 'teste-09',
    code: 'Teste 09',
    title: 'Perfis Temporários > 90 dias',
    fullTitle: 'Teste 09 - Perfis Temporários acima de 90 dias',
    description: 'Lista perfis contendo INVENT, TEMP ou DEBUG na AGR_USERS com duração superior a 90 dias.',
    requiredSheets: ['AGR_USERS'],
    configured: true,
  },
  {
    id: 'teste-10',
    code: 'Teste 10',
    title: 'Perfis fora padrão governança',
    fullTitle: 'Teste 10 - Perfis fora padrão governança',
    description: 'Verifica na AGR_DEFINE perfis criados a partir de 2024 por usuários fora da lista padrão de governança.',
    requiredSheets: ['AGR_DEFINE'],
    configured: true,
  },
  {
    id: 'teste-11',
    code: 'Teste 11',
    title: 'Perfis criados incorretos',
    fullTitle: 'Teste 11 - Perfis criados incorretos',
    description: 'Regra reservada — ainda não configurada na versão original.',
    requiredSheets: [],
    configured: false,
  },
  {
    id: 'teste-12',
    code: 'Teste 12',
    title: 'Cargo SU01 diferente da ZBOT103',
    fullTitle: 'Teste 12 - Cargo SU01 diferente da ZBOT103',
    description: 'Compara o Cargo do usuário (ZBO108) com a Função (SUIM) para apontar divergências.',
    requiredSheets: ['ZBO108', 'SUIM'],
    configured: true,
  },
  {
    id: 'teste-13',
    code: 'Teste 13',
    title: 'Perfil Funcional - ABAP - ED1 110',
    fullTitle: 'Teste 13 - Usuários –Perfil Funcional - ABAP - ED1 110',
    description: 'Lista usuários com mais de um perfil atribuído na aba SAP, agrupados por usuário.',
    requiredSheets: ['SAP'],
    configured: true,
  },
  {
    id: 'teste-14',
    code: 'Teste 14',
    title: 'Não configurado',
    fullTitle: 'Teste 14 - Não configurado',
    description: 'Regra reservada — ainda não configurada na versão original.',
    requiredSheets: [],
    configured: false,
  },
  {
    id: 'teste-15',
    code: 'Teste 15',
    title: 'Não configurado',
    fullTitle: 'Teste 15 - Não configurado',
    description: 'Regra reservada — ainda não configurada na versão original.',
    requiredSheets: [],
    configured: false,
  },
  {
    id: 'teste-16',
    code: 'Teste 16',
    title: 'Usuários com SAP_ALL - PRD',
    fullTitle: 'Teste 16 - Usuários com SAP_ALL - PRD',
    description: 'Lista usuários com perfil na aba SAP removendo a lista de contas técnicas autorizadas em PRD.',
    requiredSheets: ['SAP'],
    configured: true,
  },
  {
    id: 'teste-16-1',
    code: 'Teste 16.1',
    title: 'Usuários com SAP_ALL - DEV',
    fullTitle: 'Teste 16.1 - Usuários com SAP_ALL - DEV',
    description: 'Lista usuários com perfil na aba SAP removendo a lista de contas técnicas autorizadas em DEV.',
    requiredSheets: ['SAP'],
    configured: true,
  },
  {
    id: 'teste-17',
    code: 'Teste 17',
    title: 'Não configurado',
    fullTitle: 'Teste 17 - Não configurado',
    description: 'Regra reservada — ainda não configurada na versão original.',
    requiredSheets: [],
    configured: false,
  },
  {
    id: 'teste-18',
    code: 'Teste 18',
    title: 'Inativo na 103 e presente na AGR_USERS',
    fullTitle: 'Teste 18 - Inativo na 103 e presente na AGR_USERS',
    description: 'Cruza ZBO103, ZBO104 e AGR_USERS para localizar identidades presentes na ZBO103 cujo login segue ativo na AGR_USERS.',
    requiredSheets: ['ZBO103', 'ZBO104', 'AGR_USERS'],
    configured: true,
  },
];

export async function parseExcelFile(file: File): Promise<ParsedWorkbook> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, {
    type: 'array',
    raw: false,
    cellDates: false,
  });
  return {
    fileName: file.name,
    fileSize: file.size,
    sheetNames: workbook.SheetNames,
    workbook,
  };
}

function readSheet(workbook: XLSX.WorkBook, sheetName: string): SheetData {
  if (!workbook.SheetNames.includes(sheetName)) {
    throw new Error(`A planilha não possui a aba "${sheetName}".`);
  }
  const sheet = workbook.Sheets[sheetName];
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
    blankrows: false,
  });

  if (matrix.length === 0) {
    return { columns: [], rows: [] };
  }

  const headerRow = matrix[0] ?? [];
  const columns = headerRow.map((cell) => String(cell ?? '').trim());
  const rows = matrix.slice(1).map((row) =>
    columns.map((_, idx) => {
      const val = Array.isArray(row) ? row[idx] : '';
      return val === null || val === undefined ? '' : String(val).trim();
    })
  );

  return { columns, rows };
}

function requireColumns(sheetName: string, columns: string[], required: string[]): Record<string, number> {
  const colIndex: Record<string, number> = {};
  const missing: string[] = [];

  for (const req of required) {
    const idx = columns.indexOf(req);
    if (idx === -1) {
      missing.push(req);
    } else {
      colIndex[req] = idx;
    }
  }

  if (missing.length > 0) {
    throw new Error(`A aba ${sheetName} não possui a(s) coluna(s): ${missing.join(', ')}`);
  }
  return colIndex;
}

function shouldExcludeRole(funcao: string): boolean {
  const upper = funcao.trim().toUpperCase();
  if (EXCLUDED_ROLE_PREFIXES.some((prefix) => upper.startsWith(prefix))) {
    return true;
  }
  if (EXCLUDED_ROLE_TERMS.some((term) => upper.includes(term))) {
    return true;
  }
  return false;
}

/**
 * Converte datas em formatos DD/MM/YYYY, DD.MM.YYYY, YYYY-MM-DD ou número serial Excel
 * para um objeto Date normalizado à meia-noite UTC.
 */
function parseFlexibleDate(raw: string): Date | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // DD/MM/YYYY ou DD.MM.YYYY ou DD-MM-YYYY
  const brMatch = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  if (brMatch) {
    const day = Number(brMatch[1]);
    const month = Number(brMatch[2]);
    const year = Number(brMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) {
      return null;
    }
    return d;
  }

  // YYYY-MM-DD ou YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const d = new Date(Date.UTC(year, month - 1, day));
    if (
      d.getUTCFullYear() !== year ||
      d.getUTCMonth() !== month - 1 ||
      d.getUTCDate() !== day
    ) {
      return null;
    }
    return d;
  }

  // Número serial do Excel (ex.: 45292)
  if (/^\d{4,6}(?:[.,]\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed.replace(',', '.'));
    if (Number.isFinite(serial) && serial > 0) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const parsed = new Date(utcMs);
      if (!Number.isNaN(parsed.getTime())) {
        return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
      }
    }
  }

  // Fallback para strings com hora (ex.: "17/12/2026 00:00:00")
  const brWithTime = trimmed.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})\s+/);
  if (brWithTime) {
    return parseFlexibleDate(`${brWithTime[1]}/${brWithTime[2]}/${brWithTime[3]}`);
  }

  return null;
}

function formatDateBR(date: Date): string {
  const d = String(date.getUTCDate()).padStart(2, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const y = date.getUTCFullYear();
  return `${d}/${m}/${y}`;
}

function diffDaysUtc(later: Date, earlier: Date): number {
  const msPerDay = 86400000;
  return Math.floor((later.getTime() - earlier.getTime()) / msPerDay);
}

function getTodayUtcMidnight(): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function makeResult(
  test: GrcTestDefinition,
  workbook: XLSX.WorkBook,
  summary: string,
  textReport: string,
  columns: string[],
  rows: GrcResultRow[],
  totalFindings = rows.length
): GrcTestRunResult {
  return {
    testId: test.id,
    testTitle: test.fullTitle,
    sheetNamesFound: workbook.SheetNames,
    summary,
    textReport,
    columns,
    rows,
    totalFindings,
    executedAt: new Date().toLocaleString('pt-BR'),
  };
}

function runTeste01(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const zbo103 = readSheet(workbook, 'ZBO103');
  const zbo104 = readSheet(workbook, 'ZBO104');

  const idx103 = requireColumns('ZBO103', zbo103.columns, ['Identidade', 'Nome da Identidade', 'Situação']);
  const idx104 = requireColumns('ZBO104', zbo104.columns, ['Login', 'Identidade', 'Status cta']);

  const indice104 = new Map<string, { status: string; login: string }>();
  for (const row of zbo104.rows) {
    const id = row[idx104['Identidade']];
    if (!indice104.has(id)) {
      indice104.set(id, {
        status: row[idx104['Status cta']],
        login: row[idx104['Login']],
      });
    }
  }

  let totalInativos = 0;
  const findings: GrcResultRow[] = [];

  for (const row of zbo103.rows) {
    if (row[idx103['Situação']].toUpperCase() !== 'I') continue;
    totalInativos += 1;
    const identidade = row[idx103['Identidade']];
    const nome = row[idx103['Nome da Identidade']];
    const entry = indice104.get(identidade) ?? { status: '#N/D', login: '' };
    if (entry.status.toUpperCase() !== '#N/D') {
      findings.push({
        Identidade: identidade,
        Nome: nome,
        'Status cta (ZBO104)': entry.status,
        'Login (ZBO104)': entry.login,
      });
    }
  }

  const lines = [
    `Total de inativos analisados na ZBO103: ${totalInativos}`,
    `Total encontrados na ZBO104 (Status diferente de #N/D): ${findings.length}\n`,
  ];
  if (findings.length === 0) {
    lines.push('Nenhuma inconsistência encontrada.');
  } else {
    for (const item of findings) {
      lines.push(`Identidade: ${item['Identidade']}`);
      lines.push(`Nome: ${item['Nome']}`);
      lines.push(`Status cta (ZBO104): ${item['Status cta (ZBO104)']}`);
      lines.push(`Login (ZBO104): ${item['Login (ZBO104)']}`);
      lines.push('------------------------------------------');
    }
  }

  return makeResult(
    test,
    workbook,
    `${findings.length} inconsistência(s) encontrada(s) em ${totalInativos} inativo(s) da ZBO103.`,
    lines.join('\n'),
    ['Identidade', 'Nome', 'Status cta (ZBO104)', 'Login (ZBO104)'],
    findings
  );
}

function runTeste02(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agr = readSheet(workbook, 'AGR_USERS');
  const idx = requireColumns('AGR_USERS', agr.columns, [
    'Situação',
    'Id.Gestor',
    'Identidade',
    'Nome da Identidade',
  ]);
  if (agr.columns.length <= 10) {
    throw new Error('A aba AGR_USERS não possui a coluna K (11ª coluna) usada para verificar APOSENTADO/AFASTADO.');
  }

  const findings: GrcResultRow[] = [];
  for (const row of agr.rows) {
    if (row[idx['Situação']].toUpperCase() !== 'A') continue;
    if (row[idx['Id.Gestor']] !== '') continue;
    const colK = (row[10] ?? '').toUpperCase();
    if (colK.includes('APOSENTADO') || colK.includes('AFASTADO')) continue;
    findings.push({
      Identidade: row[idx['Identidade']],
      Nome: row[idx['Nome da Identidade']],
    });
  }

  const lines = [`Usuários encontrados: ${findings.length}\n`];
  for (const item of findings) {
    lines.push(`Identidade: ${item['Identidade']}`);
    lines.push(`Nome: ${item['Nome']}`);
    lines.push('----------------------------');
  }

  return makeResult(
    test,
    workbook,
    `${findings.length} usuário(s) ativo(s) sem gestor encontrado(s).`,
    lines.join('\n'),
    ['Identidade', 'Nome'],
    findings
  );
}

function runTeste03(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agr = readSheet(workbook, 'AGR_USERS');
  const usr05 = readSheet(workbook, 'USR05');

  const idxAgr = requireColumns('AGR_USERS', agr.columns, ['Nome usuário']);
  const idxUsr = requireColumns('USR05', usr05.columns, ['ID parâmetro', 'Nome usuário', 'Valor de parâmetro']);

  const zgerenteByUser = new Map<string, string>();
  for (const row of usr05.rows) {
    if (row[idxUsr['ID parâmetro']].toUpperCase() !== 'ZGERENTE') continue;
    const nome = row[idxUsr['Nome usuário']];
    if (!zgerenteByUser.has(nome)) {
      zgerenteByUser.set(nome, row[idxUsr['Valor de parâmetro']]);
    }
  }

  const findings: GrcResultRow[] = [];
  for (const row of agr.rows) {
    const nomeUsuario = row[idxAgr['Nome usuário']];
    if (!zgerenteByUser.has(nomeUsuario)) {
      findings.push({ Usuário: nomeUsuario, Problema: 'Não possui parâmetro ZGERENTE' });
      continue;
    }
    const valor = (zgerenteByUser.get(nomeUsuario) ?? '').trim();
    if (EMPTY_LOGIN_MARKERS.has(valor.toUpperCase())) {
      findings.push({ Usuário: nomeUsuario, Problema: 'Valor do parâmetro ZGERENTE vazio' });
    }
  }

  if (findings.length === 0) {
    return makeResult(
      test,
      workbook,
      'Todos os usuários estão corretos.',
      'Todos os usuários estão corretos.',
      ['Usuário', 'Problema'],
      []
    );
  }

  const lines = [`Usuários encontrados: ${findings.length}\n`];
  for (const item of findings) {
    lines.push(`Usuário: ${item['Usuário']}`);
    lines.push(`Problema: ${item['Problema']}`);
    lines.push('------------------------------------------');
  }

  return makeResult(
    test,
    workbook,
    `${findings.length} problema(s) no parâmetro ZGERENTE.`,
    lines.join('\n'),
    ['Usuário', 'Problema'],
    findings
  );
}

function runTeste04(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const zbo108 = readSheet(workbook, 'ZBO108');
  const agr = readSheet(workbook, 'AGR_USERS');

  const idx108 = requireColumns('ZBO108', zbo108.columns, ['Login']);
  const idxAgr = requireColumns('AGR_USERS', agr.columns, ['Nome usuário']);

  const usuariosAgr = new Set(agr.rows.map((r) => r[idxAgr['Nome usuário']]));
  const seenLogins = new Set<string>();
  const findings: GrcResultRow[] = [];

  for (const row of zbo108.rows) {
    const login = row[idx108['Login']];
    if (EMPTY_LOGIN_MARKERS.has(login.toUpperCase()) || seenLogins.has(login)) continue;
    seenLogins.add(login);
    if (!usuariosAgr.has(login)) {
      findings.push({ Login: login, Problema: 'Não encontrado na AGR_USERS' });
    }
  }

  if (findings.length === 0) {
    const msg = 'Todos os usuários da ZBO108 foram encontrados na AGR_USERS.';
    return makeResult(test, workbook, msg, msg, ['Login', 'Problema'], []);
  }

  const lines = [`Usuários encontrados: ${findings.length}\n`];
  for (const item of findings) {
    lines.push(`Login: ${item['Login']}`);
    lines.push(`Problema: ${item['Problema']}`);
    lines.push('------------------------------------------');
  }

  return makeResult(
    test,
    workbook,
    `${findings.length} login(s) da ZBO108 não encontrado(s) na AGR_USERS.`,
    lines.join('\n'),
    ['Login', 'Problema'],
    findings
  );
}

function runTeste05Or07(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agr = readSheet(workbook, 'AGR_USERS');
  const zbo108 = readSheet(workbook, 'ZBO108');

  const idxAgr = requireColumns('AGR_USERS', agr.columns, ['Nome usuário']);
  const loginColName =
    zbo108.columns.find((c) => ['login do usuário', 'login do usuario', 'login'].includes(c.toLowerCase())) ??
    'Login do usuário';
  const idx108 = requireColumns('ZBO108', zbo108.columns, [loginColName]);

  const logins = new Set<string>();
  for (const row of zbo108.rows) {
    const val = row[idx108[loginColName]];
    if (!EMPTY_LOGIN_MARKERS.has(val.toUpperCase())) {
      logins.add(val);
    }
  }

  const seenUsers = new Set<string>();
  const findings: GrcResultRow[] = [];
  for (const row of agr.rows) {
    const usuario = row[idxAgr['Nome usuário']];
    if (seenUsers.has(usuario)) continue;
    seenUsers.add(usuario);
    if (!logins.has(usuario)) {
      findings.push({ Usuário: usuario, Problema: 'Login não encontrado na ZBO108' });
    }
  }

  if (findings.length === 0) {
    const msg = 'Todos os usuários foram encontrados na ZBO108.';
    return makeResult(test, workbook, msg, msg, ['Usuário', 'Problema'], []);
  }

  const lines = [`Usuários encontrados: ${findings.length}\n`];
  for (const item of findings) {
    lines.push(`Usuário: ${item['Usuário']}`);
    lines.push(`Problema: ${item['Problema']}`);
    lines.push('------------------------------------------');
  }

  return makeResult(
    test,
    workbook,
    `${findings.length} usuário(s) da AGR_USERS não encontrado(s) na ZBO108.`,
    lines.join('\n'),
    ['Usuário', 'Problema'],
    findings
  );
}

function runTeste06(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agr = readSheet(workbook, 'AGR_USERS');
  const zbo108 = readSheet(workbook, 'ZBO108');

  const idxAgr = requireColumns('AGR_USERS', agr.columns, ['Função', 'Nome usuário', 'Dt.início', 'Data final']);
  const idx108 = requireColumns('ZBO108', zbo108.columns, ['Login', 'Tipo Identidade']);

  const tipoByLogin = new Map<string, string>();
  for (const row of zbo108.rows) {
    const loginKey = row[idx108['Login']].toLowerCase();
    if (!loginKey || tipoByLogin.has(loginKey)) continue;
    tipoByLogin.set(loginKey, row[idx108['Tipo Identidade']]);
  }

  const today = getTodayUtcMidnight();

  interface TerceiroItem {
    funcao: string;
    usuario: string;
    tipoIdentidade: string;
    dtInicioStr: string;
    dtFinalStr: string;
    indeterminada: boolean;
    dias: number;
  }

  const items: TerceiroItem[] = [];

  for (const row of agr.rows) {
    const funcao = row[idxAgr['Função']];
    if (shouldExcludeRole(funcao)) continue;

    const usuario = row[idxAgr['Nome usuário']];
    const tipo = tipoByLogin.get(usuario.toLowerCase()) ?? '';
    if (tipo.trim().toUpperCase() !== 'TERCEIRO') continue;

    const rawInicio = row[idxAgr['Dt.início']];
    const rawFinal = row[idxAgr['Data final']];
    const indeterminada = rawFinal.replace(/\./g, '/') === '31/12/9999';

    const dtInicio = parseFlexibleDate(rawInicio);
    if (!dtInicio) continue;

    const dtFinal = parseFlexibleDate(rawFinal);
    if (!dtFinal && !indeterminada) continue;

    const dias = indeterminada ? 999999 : diffDaysUtc(today, dtFinal!);
    if (dias > 90 || indeterminada) {
      items.push({
        funcao,
        usuario,
        tipoIdentidade: tipo,
        dtInicioStr: formatDateBR(dtInicio),
        dtFinalStr: indeterminada ? '31/12/9999' : formatDateBR(dtFinal!),
        indeterminada,
        dias,
      });
    }
  }

  items.sort((a, b) => b.dias - a.dias);

  if (items.length === 0) {
    const msg = 'Nenhum terceiro encontrado com acesso vencido há mais de 90 dias ou com validade indeterminada.';
    return makeResult(
      test,
      workbook,
      msg,
      msg,
      ['Função', 'Usuário', 'Tipo Identidade', 'Data início', 'Data final', 'Dias vencidos / Período', 'Situação'],
      []
    );
  }

  const lines = [`Usuários encontrados: ${items.length}\n`];
  const rows: GrcResultRow[] = [];

  for (const item of items) {
    const situacao = item.indeterminada
      ? 'TERCEIRO COM VALIDADE INDETERMINADA'
      : 'VENCIDO HÁ MAIS DE 90 DIAS';
    const periodo = item.indeterminada ? 'validade indeterminada' : item.dias;

    lines.push(`Função: ${item.funcao}`);
    lines.push(`Usuário: ${item.usuario}`);
    lines.push(`Tipo Identidade: ${item.tipoIdentidade}`);
    lines.push(`Data início: ${item.dtInicioStr}`);
    lines.push(`Data final: ${item.dtFinalStr}`);
    if (item.indeterminada) {
      lines.push('Período: validade indeterminada');
    } else {
      lines.push(`Dias vencidos: ${item.dias}`);
    }
    lines.push(`Situação: ${situacao}`);
    lines.push('------------------------------------------');

    rows.push({
      Função: item.funcao,
      Usuário: item.usuario,
      'Tipo Identidade': item.tipoIdentidade,
      'Data início': item.dtInicioStr,
      'Data final': item.dtFinalStr,
      'Dias vencidos / Período': periodo,
      Situação: situacao,
    });
  }

  return makeResult(
    test,
    workbook,
    `${rows.length} acesso(s) de terceiro(s) vencido(s) há mais de 90 dias ou indeterminado(s).`,
    lines.join('\n'),
    ['Função', 'Usuário', 'Tipo Identidade', 'Data início', 'Data final', 'Dias vencidos / Período', 'Situação'],
    rows
  );
}

function runTeste08(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agr = readSheet(workbook, 'AGR_USERS');
  const idx = requireColumns('AGR_USERS', agr.columns, ['Função', 'Nome usuário']);

  const filtered: Array<{ usuario: string; funcao: string }> = [];
  const counts = new Map<string, number>();

  for (const row of agr.rows) {
    const funcao = row[idx['Função']];
    const usuario = row[idx['Nome usuário']];
    if (shouldExcludeRole(funcao)) continue;
    const upperUser = usuario.toUpperCase();
    if (upperUser.startsWith('AARUNNER') || upperUser.startsWith('FF') || upperUser.startsWith('SMTMSPA')) {
      continue;
    }
    filtered.push({ usuario, funcao });
    counts.set(usuario, (counts.get(usuario) ?? 0) + 1);
  }

  const duplicated = filtered
    .filter((item) => (counts.get(item.usuario) ?? 0) > 1)
    .sort((a, b) => a.usuario.localeCompare(b.usuario));

  if (duplicated.length === 0) {
    const msg = 'Nenhum usuário com dois ou mais perfis funcionais ativos encontrado.';
    return makeResult(test, workbook, msg, msg, ['Nome usuário', 'Função'], []);
  }

  const uniqueUsers = new Set(duplicated.map((d) => d.usuario)).size;
  const lines = [`Usuários encontrados: ${uniqueUsers}\n`];
  const rows: GrcResultRow[] = [];

  for (const item of duplicated) {
    lines.push(`Nome usuário: ${item.usuario}`);
    lines.push(`Função: ${item.funcao}`);
    lines.push('------------------------------------------');
    rows.push({ 'Nome usuário': item.usuario, Função: item.funcao });
  }

  return makeResult(
    test,
    workbook,
    `${uniqueUsers} usuário(s) com dois ou mais perfis funcionais ativos (${rows.length} atribuições).`,
    lines.join('\n'),
    ['Nome usuário', 'Função'],
    rows,
    uniqueUsers
  );
}

function runTeste09(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agr = readSheet(workbook, 'AGR_USERS');
  const idx = requireColumns('AGR_USERS', agr.columns, ['Nome usuário', 'Função', 'Dt.início', 'Data final']);

  const rows: GrcResultRow[] = [];
  const lines: string[] = [];

  for (const row of agr.rows) {
    const funcao = row[idx['Função']];
    if (!/(invent|temp|debug)/i.test(funcao)) continue;
    const dtInicio = parseFlexibleDate(row[idx['Dt.início']]);
    const dtFinal = parseFlexibleDate(row[idx['Data final']]);
    if (!dtInicio || !dtFinal) continue;
    const dias = diffDaysUtc(dtFinal, dtInicio);
    if (dias <= 90) continue;

    const inicioStr = formatDateBR(dtInicio);
    const finalStr = formatDateBR(dtFinal);
    const usuario = row[idx['Nome usuário']];

    lines.push(`Usuário: ${usuario}`);
    lines.push(`Função: ${funcao}`);
    lines.push(`Data início: ${inicioStr}`);
    lines.push(`Data final: ${finalStr}`);
    lines.push(`Dias: ${dias}`);
    lines.push('---------------------------------------------');

    rows.push({
      Usuário: usuario,
      Função: funcao,
      'Data início': inicioStr,
      'Data final': finalStr,
      Dias: dias,
    });
  }

  if (rows.length === 0) {
    const msg = 'Nenhum usuário encontrado.';
    return makeResult(test, workbook, msg, msg, ['Usuário', 'Função', 'Data início', 'Data final', 'Dias'], []);
  }

  return makeResult(
    test,
    workbook,
    `${rows.length} perfil(is) temporário(s) acima de 90 dias encontrado(s).`,
    [`Usuários encontrados: ${rows.length}\n`, ...lines].join('\n'),
    ['Usuário', 'Função', 'Data início', 'Data final', 'Dias'],
    rows
  );
}

function runTeste10(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const agrDefine = readSheet(workbook, 'AGR_DEFINE');
  const idx = requireColumns('AGR_DEFINE', agrDefine.columns, ['Função', 'Usuário', 'Data']);

  const excludedUsers = new Set(['SAP', 'RFC.ADM', 'RFC.GRC', 'SAPADM', 'SM_ADMIN_ECP']);
  const rows: GrcResultRow[] = [];
  const lines: string[] = [];

  for (const row of agrDefine.rows) {
    const funcao = row[idx['Função']];
    const usuario = row[idx['Usuário']];
    const data = parseFlexibleDate(row[idx['Data']]);
    if (!data || data.getUTCFullYear() < 2024) continue;
    if (excludedUsers.has(usuario.toUpperCase())) continue;

    const dataFormatada = formatDateBR(data);
    lines.push(`Função: ${funcao}`);
    lines.push(`Usuário: ${usuario}`);
    lines.push(`Data: ${dataFormatada}`);
    lines.push('------------------------------------------');

    rows.push({
      Função: funcao,
      Usuário: usuario,
      Data: dataFormatada,
    });
  }

  if (rows.length === 0) {
    const msg = 'Nenhum perfil criado incorretamente foi encontrado.';
    return makeResult(test, workbook, msg, msg, ['Função', 'Usuário', 'Data'], []);
  }

  return makeResult(
    test,
    workbook,
    `${rows.length} perfil(is) fora do padrão de governança encontrado(s).`,
    [`Perfis encontrados: ${rows.length}\n`, ...lines].join('\n'),
    ['Função', 'Usuário', 'Data'],
    rows
  );
}

function runTeste12(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const zbo108 = readSheet(workbook, 'ZBO108');
  const suim = readSheet(workbook, 'SUIM');

  const idx108 = requireColumns('ZBO108', zbo108.columns, [
    'Login',
    'Identidade',
    'Nome da Identidade',
    'Cargo do usuário',
  ]);
  const idxSuim = requireColumns('SUIM', suim.columns, ['Nome usuário', 'Nome completo', 'Função']);

  const funcaoByUser = new Map<string, string>();
  for (const row of suim.rows) {
    const user = row[idxSuim['Nome usuário']];
    if (!funcaoByUser.has(user)) {
      funcaoByUser.set(user, row[idxSuim['Função']]);
    }
  }

  const rows: GrcResultRow[] = [];
  const lines: string[] = [];

  for (const row of zbo108.rows) {
    const login = row[idx108['Login']];
    if (!funcaoByUser.has(login)) continue;
    const funcaoSuim = funcaoByUser.get(login) ?? '';
    const cargo108 = row[idx108['Cargo do usuário']];
    if (cargo108.toUpperCase() !== funcaoSuim.toUpperCase()) {
      const identidade = row[idx108['Identidade']];
      const nome = row[idx108['Nome da Identidade']];
      lines.push(`Login: ${login}`);
      lines.push(`Identidade: ${identidade}`);
      lines.push(`Nome: ${nome}`);
      lines.push(`Cargo do usuário (ZBO108): ${cargo108}`);
      lines.push(`Função (SUIM): ${funcaoSuim}`);
      lines.push('------------------------------------------');

      rows.push({
        Login: login,
        Identidade: identidade,
        Nome: nome,
        'Cargo do usuário (ZBO108)': cargo108,
        'Função (SUIM)': funcaoSuim,
      });
    }
  }

  if (rows.length === 0) {
    const msg = 'Nenhuma divergência encontrada entre Cargo do usuário e Função.';
    return makeResult(
      test,
      workbook,
      msg,
      msg,
      ['Login', 'Identidade', 'Nome', 'Cargo do usuário (ZBO108)', 'Função (SUIM)'],
      []
    );
  }

  return makeResult(
    test,
    workbook,
    `${rows.length} divergência(s) encontrada(s) entre Cargo (ZBO108) e Função (SUIM).`,
    [`Divergências encontradas: ${rows.length}\n`, ...lines].join('\n'),
    ['Login', 'Identidade', 'Nome', 'Cargo do usuário (ZBO108)', 'Função (SUIM)'],
    rows
  );
}

function runTeste13(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const sap = readSheet(workbook, 'SAP');
  const idx = requireColumns('SAP', sap.columns, ['Perfis', 'Usuário', 'Nome completo']);

  const grouped = new Map<string, { nomeCompleto: string; perfis: string[] }>();
  for (const row of sap.rows) {
    const usuario = row[idx['Usuário']];
    const perfil = row[idx['Perfis']];
    const nomeCompleto = row[idx['Nome completo']];
    const existing = grouped.get(usuario);
    if (existing) {
      existing.perfis.push(perfil);
    } else {
      grouped.set(usuario, { nomeCompleto, perfis: [perfil] });
    }
  }

  const duplicatedUsers = Array.from(grouped.entries())
    .filter(([, data]) => data.perfis.length > 1)
    .sort(([a], [b]) => a.localeCompare(b));

  if (duplicatedUsers.length === 0) {
    const msg = 'Nenhum usuário duplicado encontrado.';
    return makeResult(test, workbook, msg, msg, ['Usuário', 'Nome completo', 'Perfil'], []);
  }

  const lines = [`Usuários encontrados: ${duplicatedUsers.length}\n`];
  const rows: GrcResultRow[] = [];

  for (const [usuario, data] of duplicatedUsers) {
    const sortedPerfis = [...data.perfis].sort((a, b) => a.localeCompare(b));
    lines.push(`Usuário: ${usuario}`);
    lines.push(`Nome completo: ${data.nomeCompleto}`);
    for (const perfil of sortedPerfis) {
      lines.push(`Perfil: ${perfil}`);
      rows.push({
        Usuário: usuario,
        'Nome completo': data.nomeCompleto,
        Perfil: perfil,
      });
    }
    lines.push('------------------------------------------');
    lines.push('');
  }

  return makeResult(
    test,
    workbook,
    `${duplicatedUsers.length} usuário(s) com múltiplos perfis na aba SAP (${rows.length} registros).`,
    lines.join('\n'),
    ['Usuário', 'Nome completo', 'Perfil'],
    rows,
    duplicatedUsers.length
  );
}

function runTesteSapAll(
  test: GrcTestDefinition,
  workbook: XLSX.WorkBook,
  excludedList: string[]
): GrcTestRunResult {
  const sap = readSheet(workbook, 'SAP');
  const idx = requireColumns('SAP', sap.columns, ['Nome usuário', 'Perfil']);

  const excludedSet = new Set(excludedList.map((u) => u.toUpperCase()));
  const rows: GrcResultRow[] = [];
  const lines: string[] = [];

  for (const row of sap.rows) {
    const nome = row[idx['Nome usuário']];
    const perfil = row[idx['Perfil']];
    if (excludedSet.has(nome.toUpperCase())) continue;

    lines.push(`Nome usuário: ${nome}`);
    lines.push(`Perfil: ${perfil}`);
    lines.push('------------------------------------------');
    rows.push({ 'Nome usuário': nome, Perfil: perfil });
  }

  if (rows.length === 0) {
    const msg = 'Nenhum usuário com SAP_ALL - PRD encontrado.';
    return makeResult(test, workbook, msg, msg, ['Nome usuário', 'Perfil'], []);
  }

  return makeResult(
    test,
    workbook,
    `${rows.length} usuário(s) fora da lista de exceções encontrado(s).`,
    [`Usuários encontrados: ${rows.length}\n`, ...lines].join('\n'),
    ['Nome usuário', 'Perfil'],
    rows
  );
}

function runTeste18(test: GrcTestDefinition, workbook: XLSX.WorkBook): GrcTestRunResult {
  const zbo103 = readSheet(workbook, 'ZBO103');
  const zbo104 = readSheet(workbook, 'ZBO104');
  const agr = readSheet(workbook, 'AGR_USERS');

  const idx103 = requireColumns('ZBO103', zbo103.columns, ['Identidade']);
  const idx104 = requireColumns('ZBO104', zbo104.columns, ['Identidade', 'Login']);
  const idxAgr = requireColumns('AGR_USERS', agr.columns, ['Nome usuário']);

  const usuariosAgr = new Set(agr.rows.map((r) => r[idxAgr['Nome usuário']]));
  const indice104 = new Map<string, string>();
  for (const row of zbo104.rows) {
    const id = row[idx104['Identidade']];
    if (id !== '') {
      indice104.set(id, row[idx104['Login']]);
    }
  }

  const rows: GrcResultRow[] = [];
  const lines: string[] = [];

  for (const row of zbo103.rows) {
    const identidade = row[idx103['Identidade']];
    if (!indice104.has(identidade)) continue;
    const login = indice104.get(identidade) ?? '';
    if (usuariosAgr.has(login)) {
      lines.push(`Identidade: ${identidade}`);
      lines.push(`Login: ${login}`);
      lines.push('------------------------------------------');
      rows.push({ Identidade: identidade, Login: login });
    }
  }

  if (rows.length === 0) {
    const msg = 'Nenhuma identidade da ZBO103 foi encontrada na ZBO104.';
    return makeResult(test, workbook, msg, msg, ['Identidade', 'Login'], []);
  }

  return makeResult(
    test,
    workbook,
    `${rows.length} registro(s) encontrado(s) na ZBO103 presentes na AGR_USERS.`,
    [`Registros encontrados: ${rows.length}\n`, ...lines].join('\n'),
    ['Identidade', 'Login'],
    rows
  );
}

export function executeGrcTest(testId: string, parsed: ParsedWorkbook): GrcTestRunResult {
  const test = GRC_TESTS.find((item) => item.id === testId);
  if (!test) {
    throw new Error(`Teste desconhecido: ${testId}`);
  }
  if (!test.configured) {
    const msg = 'Este teste ainda não foi configurado.';
    return makeResult(test, parsed.workbook, msg, msg, [], []);
  }

  switch (test.id) {
    case 'teste-01':
      return runTeste01(test, parsed.workbook);
    case 'teste-02':
      return runTeste02(test, parsed.workbook);
    case 'teste-03':
      return runTeste03(test, parsed.workbook);
    case 'teste-04':
      return runTeste04(test, parsed.workbook);
    case 'teste-05':
    case 'teste-07':
      return runTeste05Or07(test, parsed.workbook);
    case 'teste-06':
      return runTeste06(test, parsed.workbook);
    case 'teste-08':
      return runTeste08(test, parsed.workbook);
    case 'teste-09':
      return runTeste09(test, parsed.workbook);
    case 'teste-10':
      return runTeste10(test, parsed.workbook);
    case 'teste-12':
      return runTeste12(test, parsed.workbook);
    case 'teste-13':
      return runTeste13(test, parsed.workbook);
    case 'teste-16':
      return runTesteSapAll(test, parsed.workbook, [
        'AP_WF', 'DDIC', 'RFC.ADM', 'RFC.GRC', 'SAP*', 'SAPADM', 'SAPJOB',
        'SAPJOBLEDGER', 'SAPJOBUSER', 'SAPSUPPORT', 'SAP_OSS1', 'SEV_BWF',
        'SLLNFE', 'WF-BATCH', 'XI.COUPA',
      ]);
    case 'teste-16-1':
      return runTesteSapAll(test, parsed.workbook, [
        'AP_WF', 'DDIC', 'RFC.ADM', 'RFC.GRC', 'SAP*', 'SAPADM', 'SAPJOB',
        'SAPJOBLEDGER', 'SAPJOBUSER', 'SAPSUPPORT', 'SAP_OSS1', 'SEV_BWF',
        'SLLNFE', 'WF-BATCH', 'AP_WF_ED1', 'SUPBRNSAP', 'SUPCSMSAP', 'SUPHYPSAP', 'SUPMYSAP',
      ]);
    case 'teste-18':
      return runTeste18(test, parsed.workbook);
    default:
      return makeResult(
        test,
        parsed.workbook,
        'Este teste ainda não foi configurado.',
        'Este teste ainda não foi configurado.',
        [],
        []
      );
  }
}

export function exportGrcResultToExcel(result: GrcTestRunResult, sourceFileName: string): void {
  const workbook = XLSX.utils.book_new();

  if (result.rows.length > 0) {
    const sanitizedRows = result.rows.map((row) => {
      const next: Record<string, string | number> = {};
      for (const [key, value] of Object.entries(row)) {
        next[key] = typeof value === 'string' ? sanitizeSpreadsheetCell(value) : value;
      }
      return next;
    });
    const sheet = XLSX.utils.json_to_sheet(sanitizedRows);
    sheet['!cols'] = result.columns.map((col) => ({
      wch: Math.max(col.length + 4, 22),
    }));
    XLSX.utils.book_append_sheet(workbook, sheet, 'Resultado');
  }

  const summarySheet = XLSX.utils.json_to_sheet([
    { Campo: 'Teste', Valor: sanitizeSpreadsheetCell(result.testTitle) },
    { Campo: 'Planilha Analisada', Valor: sanitizeSpreadsheetCell(sourceFileName) },
    { Campo: 'Resumo', Valor: sanitizeSpreadsheetCell(result.summary) },
    { Campo: 'Total de Ocorrências', Valor: result.totalFindings },
    { Campo: 'Executado em', Valor: result.executedAt },
  ]);
  summarySheet['!cols'] = [{ wch: 24 }, { wch: 64 }];
  XLSX.utils.book_append_sheet(workbook, summarySheet, 'Resumo');

  const safeTestId = result.testId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `monitoramento_grc_${safeTestId}.xlsx`;
  XLSX.writeFile(workbook, fileName);
}
