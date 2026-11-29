import { describe, it, expect } from 'vitest'
import { formatShortPositionCode } from '../warehouseUtils'

describe('formatShortPositionCode', () => {
    it('rút gọn mã vị trí chuẩn dạng K1D1A05T502 thành A2, B2, C1', () => {
        expect(formatShortPositionCode('K1D1A05T502')).toBe('A2')
        expect(formatShortPositionCode('K1D1B05T502')).toBe('B2')
        expect(formatShortPositionCode('K1D1C05T501')).toBe('C1')
        expect(formatShortPositionCode('K2D3A12T101')).toBe('A1')
        expect(formatShortPositionCode('K1D1A05T510')).toBe('A10')
    })

    it('hỗ trợ kèm tầng khi gộp nhiều tầng (includeLevel = true)', () => {
        expect(formatShortPositionCode('K1D1A05T502', true)).toBe('T5-A2')
        expect(formatShortPositionCode('K1D1C05T101', true)).toBe('T1-C1')
    })

    it('giữ nguyên mã gốc nếu không khớp định dạng chuẩn', () => {
        expect(formatShortPositionCode('SANH-01')).toBe('SANH-01')
        expect(formatShortPositionCode('')).toBe('')
        expect(formatShortPositionCode(null)).toBe('')
    })
})
