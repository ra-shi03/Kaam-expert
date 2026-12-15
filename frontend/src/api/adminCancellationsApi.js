import { apiRequest } from './http.js'

export const adminCancellationsApi = {
  listReasons: () => apiRequest('/admin/cancellations/reasons', { method: 'GET' }),
  createReason: (payload) => apiRequest('/admin/cancellations/reasons', { method: 'POST', body: payload }),
  updateReason: (id, payload) => apiRequest(`/admin/cancellations/reasons/${id}`, { method: 'PATCH', body: payload }),
  deleteReason: (id) => apiRequest(`/admin/cancellations/reasons/${id}`, { method: 'DELETE' }),
  listCancellations: (params = {}) => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '' && v !== 'all') qs.set(k, v)
    })
    return apiRequest(`/admin/cancellations?${qs.toString()}`, { method: 'GET' })
  },
}
