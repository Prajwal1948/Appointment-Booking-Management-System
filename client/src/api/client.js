const API_BASE = import.meta.env.VITE_API_BASE_URL || '';

export function getStoredToken() {
  return localStorage.getItem('appointflow_token') || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem('appointflow_token', token);
  } else {
    localStorage.removeItem('appointflow_token');
  }
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(payload.error || `Request failed (${response.status})`);
    err.status = response.status;
    throw err;
  }
  return payload;
}

export const api = {
  health: () => request('/api/health'),
  auth: {
    register: (body) => request('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
    login: (body) => request('/api/auth/login', { method: 'POST', body: JSON.stringify(body) }),
    me: () => request('/api/auth/me'),
    updateProfile: (body) => request('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(body) }),
  },
  providers: {
    list: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return request(`/api/providers${qs ? `?${qs}` : ''}`);
    },
    get: (id) => request(`/api/providers/${id}`),
  },
  services: {
    mine: () => request('/api/services/mine'),
    create: (body) => request('/api/services', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => request(`/api/services/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    remove: (id) => request(`/api/services/${id}`, { method: 'DELETE' }),
  },
  slots: {
    forProvider: (providerId) => request(`/api/slots?providerId=${providerId}`),
    mine: () => request('/api/slots/mine'),
    create: (body) => request('/api/slots', { method: 'POST', body: JSON.stringify(body) }),
    bulkCreate: (body) => request('/api/slots/bulk', { method: 'POST', body: JSON.stringify(body) }),
    toggle: (id, isAvailable) =>
      request(`/api/slots/${id}`, { method: 'PATCH', body: JSON.stringify({ isAvailable }) }),
    remove: (id) => request(`/api/slots/${id}`, { method: 'DELETE' }),
  },
  appointments: {
    list: (params = {}) => {
      const qs = new URLSearchParams(params).toString();
      return request(`/api/appointments${qs ? `?${qs}` : ''}`);
    },
    book: (body) => request('/api/appointments', { method: 'POST', body: JSON.stringify(body) }),
    reschedule: (id, newSlotId) =>
      request(`/api/appointments/${id}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify({ newSlotId }),
      }),
    updateStatus: (id, status, reason = '') =>
      request(`/api/appointments/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      }),
    history: (id) => request(`/api/appointments/${id}/history`),
  },
  notifications: {
    mine: () => request('/api/notifications/mine'),
  },
  admin: {
    overview: () => request('/api/admin/overview'),
    users: (role = 'all') => request(`/api/admin/users?role=${encodeURIComponent(role)}`),
    updateUser: (id, body) =>
      request(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
    notifications: () => request('/api/admin/notifications'),
  },
};
