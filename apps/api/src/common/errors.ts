export const ErrorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  STATE_CONFLICT: 'STATE_CONFLICT',
  IDEMPOTENCY_CONFLICT: 'IDEMPOTENCY_CONFLICT',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  UNSUPPORTED_MEDIA: 'UNSUPPORTED_MEDIA',
  RATE_LIMITED: 'RATE_LIMITED',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = typeof ErrorCodes[keyof typeof ErrorCodes];

export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly status: number;
  public readonly details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, status: number, details?: Record<string, unknown>) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  static badRequest(message: string, details?: Record<string, unknown>) {
    return new AppError(ErrorCodes.VALIDATION_ERROR, message, 400, details);
  }

  static unauthenticated(message = 'Thông tin xác thực không hợp lệ hoặc đã hết hạn.') {
    return new AppError(ErrorCodes.UNAUTHENTICATED, message, 401);
  }

  static accountDisabled(message = 'Tài khoản đã bị vô hiệu hóa.') {
    return new AppError(ErrorCodes.ACCOUNT_DISABLED, message, 403);
  }

  static forbidden(message = 'Bạn không có quyền thực hiện thao tác này.') {
    return new AppError(ErrorCodes.FORBIDDEN, message, 403);
  }

  static notFound(message = 'Không tìm thấy tài nguyên yêu cầu.') {
    return new AppError(ErrorCodes.NOT_FOUND, message, 404);
  }

  static stateConflict(message: string, details?: Record<string, unknown>) {
    return new AppError(ErrorCodes.STATE_CONFLICT, message, 409, details);
  }

  static idempotencyConflict(message: string, details?: Record<string, unknown>) {
    return new AppError(ErrorCodes.IDEMPOTENCY_CONFLICT, message, 409, details);
  }

  static rateLimited(message = 'Quá nhiều yêu cầu. Vui lòng thử lại sau.') {
    return new AppError(ErrorCodes.RATE_LIMITED, message, 429);
  }

  static internal(message = 'Lỗi hệ thống nội bộ.') {
    return new AppError(ErrorCodes.INTERNAL_ERROR, message, 500);
  }
}
