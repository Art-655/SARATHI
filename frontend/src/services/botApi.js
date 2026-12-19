import Cookies from 'js-cookie';

const BOT_API_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';
export const AUTH_TOKEN_KEY = 'sarathi_auth_token';

export function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || sessionStorage.getItem(AUTH_TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    }
    Cookies.remove('sarathi_session', { path: '/' });
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAuthStorage() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem('sarathi_user');
    sessionStorage.removeItem(AUTH_TOKEN_KEY);
    sessionStorage.removeItem('sarathi_user');
    Cookies.remove('sarathi_session', { path: '/' });
  } catch {
    // Ignore storage errors
  }
}

function buildHeaders(extraHeaders = {}) {
  const headers = { ...extraHeaders };
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

function notifyUnauthorized(detail) {
  clearAuthStorage();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sarathi:unauthorized', { detail: { message: detail } }));
  }
}

async function requestJson(endpoint, options = {}) {
  const response = await fetch(`${BOT_API_URL}${endpoint}`, {
    ...options,
    headers: buildHeaders(options.headers),
  });
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    const msg = errorData.detail || `HTTP ${response.status}: ${response.statusText}`;
    if (response.status === 401) {
      notifyUnauthorized(msg);
    }
    const err = new Error(msg);
    err.status = response.status;
    throw err;
  }
  return response.json();
}

function postJson(endpoint, body) {
  return requestJson(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function getJson(endpoint) {
  return requestJson(endpoint);
}

export const botApi = {
  async verifySession() {
    const token = getAuthToken();
    if (!token) {
      return { valid: false, reason: 'missing', message: 'No authentication token found.' };
    }
    try {
      const response = await fetch(`${BOT_API_URL}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        const reason = response.status === 401 || response.status === 403 ? 'unauthorized' : 'server';
        return {
          valid: false,
          reason,
          message: errorData.detail || `HTTP ${response.status}`,
        };
      }
      const data = await response.json();
      if (data?.authenticated && data?.user) {
        return { valid: true, user: data.user, expires_at: data.expires_at };
      }
      return { valid: false, reason: 'unauthorized', message: 'Session not authenticated.' };
    } catch (error) {
      return {
        valid: false,
        reason: 'network',
        message: error.message || 'Unable to verify authentication with server.',
      };
    }
  },

  async login(mobileNumber, password) {
    try {
      return await postJson('/api/login', { mobile_number: mobileNumber, password });
    } catch (error) {
      return { success: false, message: error.message, session_saved: false };
    }
  },

  async register(userData) {
    try {
      return await postJson('/api/register', {
        first_name: userData.firstName,
        last_name: userData.lastName,
        mobile_number: userData.mobileNumber,
        email: userData.email || '',
        password: userData.password,
        confirm_password: userData.confirmPassword,
      });
    } catch (error) {
      return { success: false, message: error.message || 'Failed to complete registration.' };
    }
  },

  async getMyComplaints(forceRefresh = false) {
    try {
      const qs = forceRefresh ? '?refresh=true' : '';
      return await getJson(`/api/user/complaints${qs}`);
    } catch (error) {
      return {
        success: false,
        citizen_name: '',
        citizen_role: 'citizen',
        complaints: [],
        is_live: false,
        message: error.message || 'Unable to connect to PMC complaints service.',
      };
    }
  },

  async logout() {
    try {
      return await postJson('/api/logout', {});
    } catch (error) {
      return { success: false, message: error.message };
    }
  },

  async sendOtp(mobileNumber) {
    try {
      return await postJson('/api/login/send-otp', { mobile_number: mobileNumber });
    } catch (error) {
      return { success: false, message: error.message };
    }
  },

  async verifyOtp(sessionId, otp) {
    try {
      return await postJson('/api/login/verify-otp', { session_id: sessionId, otp });
    } catch (error) {
      return { success: false, message: error.message };
    }
  },

  async cancelOtp(sessionId) {
    try {
      await postJson('/api/login/cancel-otp', { session_id: sessionId });
    } catch {
      // Ignore cancellation failures
    }
  },

  async chatWithAgent({ message, history = [], imageData = null }) {
    try {
      return await postJson('/api/agent/chat', {
        message,
        history,
        image_data: imageData,
      });
    } catch (error) {
      return {
        reply: `Unable to reach Sarathi service: ${error.message}`,
        tools_used: [],
        action_type: 'error',
      };
    }
  },

  async reverseGeocode(latitude, longitude) {
    try {
      return await postJson('/api/geo/reverse', { latitude, longitude });
    } catch (error) {
      return { success: false, message: error.message };
    }
  },

  async inspectPipeline(userInput, imageData = null, latitude = null, longitude = null) {
    try {
      return await postJson('/api/pipeline/inspect', {
        user_input: userInput,
        image_data: imageData,
        latitude,
        longitude,
      });
    } catch (error) {
      return { success: false, message: error.message };
    }
  },

  async runHeadlessAutofill(userInput, imageData = null, latitude = null, longitude = null) {
    try {
      return await postJson('/api/pipeline/autofill', {
        user_input: userInput,
        image_data: imageData,
        latitude,
        longitude,
      });
    } catch (error) {
      return { success: false, message: error.message };
    }
  },
};

export default botApi;
