const FORMAT = "cashbook.ledger";
const VERSION = 1;

export function serializeLedgerBackup(flows: readonly object[]): string {
  return JSON.stringify({
    format: FORMAT,
    schemaVersion: VERSION,
    exportedAt: new Date().toISOString(),
    flows,
  });
}

export function parseLedgerBackup<Flow extends object>(content: string): Flow[] {
  const data = JSON.parse(content.trim());
  if (!Array.isArray(data) && (data?.format !== FORMAT || data.schemaVersion !== VERSION)) {
    throw new Error("账本备份格式或版本不受支持");
  }
  const flows: unknown = Array.isArray(data) ? data : data.flows;
  if (!Array.isArray(flows) || flows.some(row => !row || typeof row !== "object" || Array.isArray(row))) {
    throw new Error("备份文件的流水数据格式有误");
  }
  return flows as Flow[];
}
