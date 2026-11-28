
import {
  mkdir,
  readFile,
  writeFile,
  link,
  unlink
} from "node:fs/promises";

import {
  resolve,
  dirname,
  join
} from "node:path";

import { randomUUID } from "node:crypto";

import {
  StorageError,
  type DocumentStorage,
  type DocumentJobMetadata
} from "./storage.js";

const UUID_V4 =
  "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}";

const jobIdPattern = new RegExp(
  `^${UUID_V4}$`
);

const objectKeyPattern = new RegExp(
  `^documents/${UUID_V4}/${UUID_V4}\\.pdf$`
);

function hasErrorCode(
  error: unknown,
  code: string
): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
}

export class LocalDocumentStorage
  implements DocumentStorage {

  private readonly root: string;

  constructor(rootDirectory: string) {
    if (!rootDirectory) {
      throw new StorageError(
        "Local storage directory is required"
      );
    }

    this.root = resolve(rootDirectory);
  }

  private jobPath(jobId: string): string {
    if (!jobIdPattern.test(jobId)) {
      throw new StorageError("Invalid job ID");
    }

    return join(
      this.root,
      "document-jobs",
      `${jobId.toLowerCase()}.json`
    );
  }

  private pdfPath(objectKey: string): string {
    if (!objectKeyPattern.test(objectKey)) {
      throw new StorageError("Invalid object key");
    }

    return join(this.root, objectKey);
  }

  private async readOptional(
    path: string
  ): Promise<Buffer | null> {
    try {
      return await readFile(path);
    } catch (error) {
      if (hasErrorCode(error, "ENOENT")) {
        return null;
      }

      throw new StorageError(
        "Unable to read local storage object"
      );
    }
  }


  private async createIfAbsent(
    destination: string,
    content: Buffer
  ): Promise<void> {
    const temporary =
      `${destination}.${randomUUID()}.tmp`;

    try {
      await mkdir(dirname(destination), {
        recursive: true
      });

      await writeFile(temporary, content, {
        flag: "wx",
        mode: 0o600
      });

      try {
        await link(temporary, destination);
      } catch (error) {
        if (!hasErrorCode(error, "EEXIST")) {
          throw error;
        }
      }
    } catch {
      throw new StorageError(
        "Unable to write local storage object"
      );
    } finally {
      try {
        await unlink(temporary);
      } catch (error) {
        if (!hasErrorCode(error, "ENOENT")) {
          console.warn(
            JSON.stringify({
              level: "warn",
              service: "document-service",
              message: "Unable to clean temporary storage object"
            })
          );
        }
      }
    }
  }


  async getJob(
    jobId: string
  ): Promise<DocumentJobMetadata | null> {
    const content = await this.readOptional(
      this.jobPath(jobId)
    );

    if (content === null) {
      return null;
    }

    try {
      const metadata = JSON.parse(
        content.toString("utf8")
      ) as DocumentJobMetadata;

      if (
        metadata.jobId !== jobId.toLowerCase() ||
        !jobIdPattern.test(metadata.orderId) ||
        !/^[a-f0-9]{64}$/.test(
          metadata.payloadHash
        ) ||
        metadata.objectKey !==
          `documents/${metadata.orderId}/${metadata.jobId}.pdf`
      ) {
        throw new Error("Invalid metadata");
      }

      return metadata;
    } catch {
      throw new StorageError(
        "Invalid stored job metadata"
      );
    }
  }

  async reserveJob(
    metadata: DocumentJobMetadata
  ): Promise<DocumentJobMetadata> {
    await this.createIfAbsent(
      this.jobPath(metadata.jobId),
      Buffer.from(
        JSON.stringify(metadata),
        "utf8"
      )
    );

    const stored = await this.getJob(
      metadata.jobId
    );

    if (!stored) {
      throw new StorageError(
        "Unable to reserve document job"
      );
    }

    return stored;
  }

  async readPdf(
    objectKey: string
  ): Promise<Buffer | null> {
    return this.readOptional(
      this.pdfPath(objectKey)
    );
  }

  async writePdfIfAbsent(
    objectKey: string,
    content: Buffer
  ): Promise<void> {
    await this.createIfAbsent(
      this.pdfPath(objectKey),
      content
    );
  }
}
