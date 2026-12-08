import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { UserProfile } from '../../types/domain';

export interface AuthUser extends UserProfile {
  mustChangePassword?: boolean;
  isActive?: boolean;
}

export interface AuthState {
  isHydrated: boolean;
  isAuthenticated: boolean;
  user: AuthUser | null;
  sessionNotice: string | null;
}

const initialState: AuthState = {
  isHydrated: false,
  isAuthenticated: false,
  user: null,
  sessionNotice: null,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setHydrated(state, action: PayloadAction<boolean>) {
      state.isHydrated = action.payload;
    },
    setSession(state, action: PayloadAction<AuthUser>) {
      state.isAuthenticated = true;
      state.isHydrated = true;
      state.user = action.payload;
      state.sessionNotice = null;
    },
    setMustChangePassword(state, action: PayloadAction<boolean>) {
      if (state.user) {
        state.user.mustChangePassword = action.payload;
      }
    },
    signOut(
      state,
      action: PayloadAction<{ notice?: string } | undefined>,
    ) {
      state.isAuthenticated = false;
      state.isHydrated = true;
      state.user = null;
      state.sessionNotice = action.payload?.notice ?? null;
    },
    clearSessionNotice(state) {
      state.sessionNotice = null;
    },
  },
});

export const {
  setHydrated,
  setSession,
  setMustChangePassword,
  signOut,
  clearSessionNotice,
} = authSlice.actions;
export default authSlice.reducer;
