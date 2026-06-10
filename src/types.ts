export interface UserDocument {
  id: string;
  name: string;
  userId: string;
  size: number;
  type: string;
  chunkCount: number;
  uploadedAt: string; // ISO String
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  userId: string;
  text: string;
  index: number;
}

export interface ChatSession {
  id: string;
  title: string;
  userId: string;
  documentId: string | null; // null if chatting with all documents
  createdAt: string; // ISO String
  updatedAt: string; // ISO String
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  userId: string;
  role: 'user' | 'model';
  text: string;
  createdAt: string; // ISO String
  sourceChunks?: Array<{
    documentId: string;
    documentName: string;
    text: string;
    similarity: number;
  }>;
}

export interface RAGQueryRequest {
  sessionId: string;
  documentId: string | null; // null means query across all user's documents
  query: string;
}

export interface RAGQueryResponse {
  answer: string;
  sources: Array<{
    documentId: string;
    documentName: string;
    text: string;
    similarity: number;
  }>;
}

export interface DocumentUploadRequest {
  name: string;
  content: string; // plain text parsed on the client
  size: number;
  type: string;
}
