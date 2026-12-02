export type WalletOperation = {
  version: 1;
  key: string;
  userId: number;
  amountCoin: number;
  reason: string;
};
type OperationInput = Pick<WalletOperation, 'userId' | 'amountCoin' | 'reason'>;
type OperationStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const storageKey = (adminId: number) => {
  if (!Number.isSafeInteger(adminId) || adminId <= 0) throw new Error('Cần đăng nhập quản trị viên trước khi điều chỉnh ví.');
  return `admin-wallet-operation:${adminId}`;
};
function validInput(value: Partial<OperationInput>) {
  return Number.isSafeInteger(value.userId) && value.userId! > 0
    && Number.isSafeInteger(value.amountCoin) && value.amountCoin !== 0
    && typeof value.reason === 'string' && value.reason.trim().length > 0;
}

export function readWalletOperation(storage: OperationStorage, adminId: number): WalletOperation | null {
  const key = storageKey(adminId);
  try {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const value = JSON.parse(raw);
    if (!value || value.version !== 1 || typeof value.key !== 'string' || !value.key.trim() || !validInput(value)) {
      throw new Error('Invalid operation');
    }
    return { version: 1, key: value.key, userId: value.userId, amountCoin: value.amountCoin, reason: value.reason };
  } catch {
    throw new Error('Không đọc được thao tác ví chưa xác nhận. Hãy kiểm tra lịch sử ví trước khi tiếp tục; không xóa dữ liệu phiên để thử lại.');
  }
}

export function beginWalletOperation(storage: OperationStorage, adminId: number, input: OperationInput): WalletOperation {
  if (!validInput(input)) throw new Error('Người dùng, số Coin hoặc lý do điều chỉnh không hợp lệ.');
  const pending = readWalletOperation(storage, adminId);
  const reason = input.reason.trim();
  if (pending) {
    if (pending.userId !== input.userId || pending.amountCoin !== input.amountCoin || pending.reason !== reason) {
      throw new Error('Cần xác nhận kết quả thao tác ví trước đó trước khi tạo thao tác mới.');
    }
    return pending;
  }
  const operation: WalletOperation = { version: 1, key: crypto.randomUUID(), userId: input.userId, amountCoin: input.amountCoin, reason };
  try { storage.setItem(storageKey(adminId), JSON.stringify(operation)); }
  catch { throw new Error('Không lưu được thao tác ví trong phiên này. Chưa gửi yêu cầu điều chỉnh.'); }
  return operation;
}

export function finishWalletOperation(storage: OperationStorage, adminId: number, key: string): void {
  const operation = readWalletOperation(storage, adminId);
  if (!operation) return;
  if (operation.key !== key) throw new Error('Thao tác ví trong phiên đã thay đổi. Cần kiểm tra lại kết quả.');
  try { storage.removeItem(storageKey(adminId)); }
  catch { throw new Error('Đã nhận kết quả nhưng chưa cập nhật được phiên. Hãy kiểm tra lại cùng thao tác.'); }
}
