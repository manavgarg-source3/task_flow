import crypto from 'crypto';
import fs from 'fs';
import { stringify } from 'csv-stringify';

export interface CsvWriteSummary {
  filePath: string;
  rowCount: number;
  columnCount: number;
  byteSize: number;
  sha256: string;
}

export async function writeRecordsToCsvFile(
  filePath: string,
  columns: string[],
  rowBatches: AsyncIterable<Array<Record<string, string>>> | Array<Record<string, string>>[],
): Promise<CsvWriteSummary> {
  const stringifier = stringify({
    header: true,
    columns,
    quoted_match: /["\r\n,]/,
  });

  const fileStream = fs.createWriteStream(filePath, { encoding: 'utf8' });
  const hash = crypto.createHash('sha256');
  let byteSize = 0;
  let rowCount = 0;

  const donePromise = new Promise<void>((resolve, reject) => {
    fileStream.on('finish', resolve);
    fileStream.on('error', reject);
    stringifier.on('error', reject);
  });

  stringifier.on('data', (chunk: Buffer | string) => {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    byteSize += buf.length;
    hash.update(buf);
    fileStream.write(buf);
  });

  stringifier.on('end', () => {
    fileStream.end();
  });

  for await (const batch of rowBatches) {
    for (const record of batch) {
      rowCount += 1;
      const canContinue = stringifier.write(record);
      if (!canContinue) {
        await new Promise<void>(resolve => stringifier.once('drain', resolve));
      }
    }
  }

  stringifier.end();
  await donePromise;

  return {
    filePath,
    rowCount,
    columnCount: columns.length,
    byteSize,
    sha256: hash.digest('hex'),
  };
}
