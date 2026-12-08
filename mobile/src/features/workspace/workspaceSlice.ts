import { createSlice } from '@reduxjs/toolkit';

export interface WorkspaceUiState {
  lastSyncedAt: string | null;
}

const initialState: WorkspaceUiState = {
  lastSyncedAt: null,
};

const workspaceSlice = createSlice({
  name: 'workspace',
  initialState,
  reducers: {},
});

export default workspaceSlice.reducer;
