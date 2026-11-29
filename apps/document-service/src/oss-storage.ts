
import OSS from "ali-oss";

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

export interface OssStorageConfig {
  region: string;
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  accessKeySecret: string;
}

export interface OssObjectClient {
  signGet?(key: string, expiresIn: number): Promise<string>;
  get(
    key: string
  ): Promise<{ content: unknown }>;

  put(
    key: string,
    content: Buffer,
    options: {
      headers: Record<string, string>;
    }
  ): Promise<unknown>;
}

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

export class OssDocumentStorage
  implements DocumentStorage {

  constructor(
    private readonly client: OssObjectClient
  ) {}

  private jobKey(jobId: string): string {
    if (!jobIdPattern.test(jobId)) {
      throw new StorageError("Invalid job ID");
    }

    return `document-jobs/${jobId.toLowerCase()}.json`;
  }

  private pdfKey(objectKey: string): string {
    if (!objectKeyPattern.test(objectKey)) {
      throw new StorageError("Invalid object key");
    }

    return objectKey;
  }

  private async readOptional(
    key: string
  ): Promise<Buffer | null> {
    try {
      const result = await this.client.get(key);

      if (!Buffer.isBuffer(result.content)) {
        throw new StorageError(
          "Invalid OSS object content"
        );
      }

      return result.content;
    } catch (error) {
      if (hasErrorCode(error, "NoSuchKey")) {
        return null;
      }

      throw new StorageError(
        "Unable to read OSS object"
      );
    }
  }

  private async createIfAbsent(
    key: string,
    content: Buffer,
    contentType: string
  ): Promise<void> {
    try {
      await this.client.put(key, content, {
        headers: {
          "x-oss-forbid-overwrite": "true",
          "x-oss-object-acl": "private",
          "Content-Type": contentType,
          "Cache-Control": "no-store"
        }
      });
    } catch (error) {
      if (
        hasErrorCode(
          error,
          "FileAlreadyExists"
        )
      ) {
        return;
      }

      throw new StorageError(
        "Unable to write OSS object"
      );
    }
  }

  async getJob(
    jobId: string
  ): Promise<DocumentJobMetadata | null> {
    const content = await this.readOptional(
      this.jobKey(jobId)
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
        "Invalid OSS job metadata"
      );
    }
  }

  async reserveJob(
    metadata: DocumentJobMetadata
  ): Promise<DocumentJobMetadata> {
    await this.createIfAbsent(
      this.jobKey(metadata.jobId),
      Buffer.from(
        JSON.stringify(metadata),
        "utf8"
      ),
      "application/json"
    );

    const stored = await this.getJob(
      metadata.jobId
    );

    if (!stored) {
      throw new StorageError(
        "Unable to reserve OSS document job"
      );
    }

    return stored;
  }

  async readPdf(
    objectKey: string
  ): Promise<Buffer | null> {
    return this.readOptional(
      this.pdfKey(objectKey)
    );
  }

  async signPdfDownload(objectKey: string, expiresIn: number): Promise<string> {
    if (!this.client.signGet) throw new StorageError("Signing is unavailable");
    return this.client.signGet(this.pdfKey(objectKey), expiresIn);
  }

  async writePdfIfAbsent(
    objectKey: string,
    content: Buffer
  ): Promise<void> {
    await this.createIfAbsent(
      this.pdfKey(objectKey),
      content,
      "application/pdf"
    );
  }
}

export function createOssDocumentStorage(
  config: OssStorageConfig
): OssDocumentStorage {
  const endpoint = new URL(config.endpoint);

  if (
    endpoint.protocol !== "https:" ||
    endpoint.username ||
    endpoint.password
  ) {
    throw new StorageError(
      "Invalid OSS endpoint configuration"
    );
  }

  const options = {
    authorizationV4: true,
    region: config.region,
    endpoint: config.endpoint,
    bucket: config.bucket,
    accessKeyId: config.accessKeyId,
    accessKeySecret: config.accessKeySecret,
    secure: true,
    timeout: 15000
  };
  const client = new OSS(options);
  // Browsers outside Alibaba Cloud need the regional Internet endpoint.
  const downloadEndpoint = new URL(endpoint);
  downloadEndpoint.hostname = endpoint.hostname.replace(
    /^(oss-[a-z0-9-]+)-internal(\.aliyuncs\.com)$/,
    "$1$2"
  );
  const signer = downloadEndpoint.hostname === endpoint.hostname
    ? client
    : new OSS({ ...options, endpoint: downloadEndpoint.href });

  return new OssDocumentStorage({
    signGet: (key, expiresIn) => signer.signatureUrlV4("GET", expiresIn, {
      queries: { "response-content-disposition": 'attachment; filename="QuickShip-' + key.split("/")[1] + '.pdf"' }
    }, key),
    get: async key => {
      const result = await client.get(key);

      return {
        content: result.content
      };
    },

    put: async (key, content, options) => {
      return client.put(
        key,
        content,
        options
      );
    }
  });
}
