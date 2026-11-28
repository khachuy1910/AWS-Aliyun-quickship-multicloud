
export interface DocumentJobMetadata {
  jobId: string;
  orderId: string;
  payloadHash: string;
  objectKey: string;
}

export interface DocumentStorage {
  signPdfDownload?(objectKey: string, expiresIn: number): Promise<string>;
  getJob(
    jobId: string
  ): Promise<DocumentJobMetadata | null>;

  reserveJob(
    metadata: DocumentJobMetadata
  ): Promise<DocumentJobMetadata>;

  readPdf(
    objectKey: string
  ): Promise<Buffer | null>;

  writePdfIfAbsent(
    objectKey: string,
    content: Buffer
  ): Promise<void>;
}

export class StorageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StorageError";
  }
}
