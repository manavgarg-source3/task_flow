import crypto from 'crypto';
import fs from 'fs';
import { parse } from 'csv-parse';

export async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function* streamCsvRowBatches(
  filePath: string,
  expectedColumns: string[],
  batchSize: number,
): AsyncGenerator<Array<{ rowNumber: number; record: Record<string, string> }>> {
  const stream = fs.createReadStream(filePath, { encoding: 'utf8' });
  const parser = parse({
    columns: header => {
      const headerCols = (header as string[]).map(h => String(h));
      for (const expected of expectedColumns) {
        if (!headerCols.includes(expected)) {
          throw new Error(
            `CSV column mismatch in ${filePath}: missing expected column "${expected}"`,
          );
        }
      }
      return headerCols;
    },
    bom: true,
    relax_quotes: false,
    skip_empty_lines: false,
  });

  const piped = stream.pipe(parser);
  let batch: Array<{ rowNumber: number; record: Record<string, string> }> = [];
  let rowNumber = 1; // 1-based data row index

  for await (const raw of piped) {
    const rec = raw as Record<string, string>;
    batch.push({ rowNumber, record: rec });
    rowNumber += 1;
    if (batch.length >= batchSize) {
      yield batch;
      batch = [];
    }
  }

  if (batch.length > 0) {
    yield batch;
  }
}
