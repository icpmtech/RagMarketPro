import express from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';

import { GoogleGenAI } from '@google/genai';
import { initializeApp } from 'firebase/app';
import {
  getFirestore,
  doc,
  setDoc,
  collection,
  getDocs,
  query,
  where,
  addDoc,
  getDoc,
  Timestamp,
  orderBy
} from 'firebase/firestore';
import { createServer as createViteServer } from 'vite';
// @ts-ignore
import * as pdfParser from 'pdf-parse';

// Prevent Node process from crashing on unhandled rejections or uncaught exceptions
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception thrown:', err);
});

// Load Firebase Config dynamically
const configPath = path.join(process.cwd(), 'firebase-applet-config.json');
if (!fs.existsSync(configPath)) {
  console.error("Critical Error: firebase-applet-config.json not found!");
  process.exit(1);
}
const firebaseConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));

// Initialize Firebase App
const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp, firebaseConfig.firestoreDatabaseId);

// Lazy Initialize Gemini SDK with User-Agent telemetry to prevent crash on missing variables
let aiClient: GoogleGenAI | null = null;
function getAI(): GoogleGenAI {
  if (!aiClient) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY environment variable is required. Please set it in Settings > Secrets.');
    }
    aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// Helper for generating content with a robust model fallback chain
async function generateContentWithFallback(params: any): Promise<any> {
  const models = ['gemini-2.5-flash', 'gemini-2.0-flash'];
  let lastError: any = null;
  const baseConfig = { ...params };
  
  for (const modelName of models) {
    try {
      console.log(`Attempting generateContent using model: ${modelName}`);
      const response = await getAI().models.generateContent({
        ...baseConfig,
        model: modelName
      });
      return response;
    } catch (err: any) {
      console.error(`generateContent failed for model ${modelName}:`, err.message || err);
      lastError = err;
    }
  }
  throw lastError || new Error('All content generation models failed.');
}

// Helper for generating embedding with model fallback
async function embedContentWithFallback(text: string): Promise<number[]> {
  const models = ['gemini-embedding-2', 'gemini-embedding-2-preview'];
  let lastError: any = null;
  
  for (const modelName of models) {
    try {
      console.log(`Attempting embedContent using model: ${modelName}`);
      const response: any = await getAI().models.embedContent({
        model: modelName,
        contents: text
      });
      const vector = response.embedding?.values || response.embeddings?.[0]?.values || response.embeddings?.values;
      if (vector && Array.isArray(vector) && vector.length > 0) {
        return vector;
      }
    } catch (err: any) {
      console.error(`embedContent failed for model ${modelName}:`, err.message || err);
      lastError = err;
    }
  }
  throw lastError || new Error('All embedding models failed.');
}

const app = express();
const PORT = 3000;

// Setup JSON parsing limits
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true, limit: '15mb' }));

// Multer in-memory storage configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // limit 10MB
});

// Helper for Cosine Similarity
function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

// Helper for clean chunking with overlap
function chunkText(text: string, chunkSize: number = 800, overlap: number = 150): string[] {
  const chunks: string[] = [];
  if (!text) return chunks;
  
  const cleanedText = text.replace(/\r\n/g, '\n').replace(/\s+/g, ' ').trim();
  if (cleanedText.length <= chunkSize) {
    return [cleanedText];
  }

  let index = 0;
  while (index < cleanedText.length) {
    let end = index + chunkSize;
    if (end > cleanedText.length) {
      end = cleanedText.length;
    } else {
      // Find space to not cut words
      const lastSpace = cleanedText.lastIndexOf(' ', end);
      if (lastSpace > index + chunkSize - 100) {
        end = lastSpace;
      }
    }
    chunks.push(cleanedText.substring(index, end).trim());
    
    if (end === cleanedText.length) {
      break;
    }
    
    const nextIndex = end - overlap;
    // Guaranteed progress: nextIndex must be strictly greater than current index
    if (nextIndex > index) {
      index = nextIndex;
    } else {
      index = end; // fallback jump forward to prevent infinite loop
    }
  }
  return chunks.filter(c => c.length > 10);
}

// 1. API Endpoint: Upload and Index Documents
app.post('/api/documents/upload', upload.single('file'), async (req, res) => {
  try {
    const userUid = req.headers['x-user-uid'] as string;
    if (!userUid) {
      res.status(401).json({ error: 'Unauthorized: missing user identifier' });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'No file uploaded' });
      return;
    }

    const { originalname, size, mimetype, buffer } = req.file;
    let textContent = '';

    // Extract text depending on file types
    if (mimetype === 'application/pdf' || originalname.endsWith('.pdf')) {
      // Attempt fast local PDF parsing first
      try {
        console.log(`Starting local PDF text extraction using pdf-parse for document: ${originalname}`);
        if (pdfParser && (pdfParser as any).PDFParse) {
          const instance = new (pdfParser as any).PDFParse({ data: buffer });
          const parsed = await instance.getText();
          textContent = parsed?.text || '';
        } else {
          const parsePdf = typeof pdfParser === 'function' ? pdfParser : (pdfParser as any).default || pdfParser;
          if (typeof parsePdf === 'function') {
            const parsed = await parsePdf(buffer);
            textContent = parsed?.text || '';
          }
        }
        console.log(`Successfully extracted ${textContent.length} characters from PDF locally using pdf-parse`);
      } catch (localErr: any) {
        console.warn('Local PDF extraction failed or not supported, trying Gemini backup:', localErr);
      }

      // If local extraction is empty or failed, fall back to Gemini visual/OCR parser
      if (!textContent || textContent.trim().length === 0) {
        try {
          console.log(`Starting fallback PDF visual/OCR extraction using Gemini for: ${originalname}`);
          const geminiParserResponse = await generateContentWithFallback({
            contents: {
              parts: [
                {
                  inlineData: {
                    data: buffer.toString('base64'),
                    mimeType: 'application/pdf'
                  }
                },
                {
                  text: 'Extract and output all readable text from this PDF document literally, preserving paragraph divisions. Do not summarize, outline, explain, or edit the content, and do not add any conversation or pleasantries. Output only the verbatim extracted document text.'
                }
              ]
            }
          });
          textContent = geminiParserResponse.text || '';
          console.log(`Successfully extracted ${textContent.length} characters from PDF using Gemini backup`);
        } catch (err: any) {
          console.error('All PDF parsing methods (local and Gemini fallback) failed:', err);
          res.status(500).json({ error: 'Failed to extract text from PDF document: ' + err.message });
          return;
        }
      }
    } else {
      // Treat as standard utf-8 plain text (plain, md, csv, json)
      textContent = buffer.toString('utf8');
    }

    if (!textContent || textContent.trim().length === 0) {
      res.status(400).json({ error: 'Document does not contain extractable text content' });
      return;
    }

    // Chunking text
    const textChunks = chunkText(textContent, 800, 150);
    const chunkCount = textChunks.length;

    if (chunkCount === 0) {
      res.status(400).json({ error: 'Document draft is too short or invalid' });
      return;
    }

    // Generate unique ID for Document
    const documentId = 'doc_' + Math.random().toString(36).substring(2, 15);

    // Compute embeddings in parallel (batches of 8 to avoid rate constraints) using standard preview embedding model
    const embeddingResultsByChunk: number[][] = [];
    for (let i = 0; i < textChunks.length; i += 8) {
      const batch = textChunks.slice(i, i + 8);
      const batchPromises = batch.map(async (text) => {
        try {
          return await embedContentWithFallback(text);
        } catch (embedErr) {
          console.error('Error generating embedding for slice:', embedErr);
          return [];
        }
      });
      const batchEmbeddings = await Promise.all(batchPromises);
      embeddingResultsByChunk.push(...batchEmbeddings);
    }

    // Create main Document record in Firestore
    const documentRef = doc(db, 'documents', documentId);
    const uploadedAt = new Date().toISOString();
    
    await setDoc(documentRef, {
      id: documentId,
      name: originalname,
      userId: userUid,
      size,
      type: mimetype,
      chunkCount,
      uploadedAt
    });

    // Write chunks into firestore sub-collection in parallel batches of 50 to maximize speed and bypass gateway timeouts
    for (let i = 0; i < textChunks.length; i += 50) {
      const chunkBatch = textChunks.slice(i, i + 50);
      const batchPromises = chunkBatch.map(async (text, offset) => {
        const index = i + offset;
        const chunkId = `chunk_${index}`;
        const chunkRef = doc(db, 'documents', documentId, 'chunks', chunkId);
        const currentEm = embeddingResultsByChunk[index] || [];
        await setDoc(chunkRef, {
          id: chunkId,
          documentId,
          userId: userUid,
          text,
          embedding: currentEm,
          index
        });
      });
      await Promise.all(batchPromises);
    }

    res.json({
      success: true,
      document: {
        id: documentId,
        name: originalname,
        userId: userUid,
        size,
        type: mimetype,
        chunkCount,
        uploadedAt
      }
    });
  } catch (error: any) {
    console.error('Error in document upload & index endpoint:', error);
    res.status(500).json({ error: error.message || 'Internal server error indexing document' });
  }
});

// 2. API Endpoint: Query Documents using Cosine Similarity Search (RAG)
app.post('/api/documents/query', async (req, res) => {
  try {
    const userUid = req.headers['x-user-uid'] as string;
    const { sessionId, documentId, query: userQuery } = req.body;

    if (!userUid) {
      res.status(401).json({ error: 'Unauthorized: missing user credentials header' });
      return;
    }
    if (!userQuery || userQuery.trim().length === 0) {
      res.status(400).json({ error: 'Missing or empty query parameter' });
      return;
    }
    if (!sessionId) {
      res.status(400).json({ error: 'Missing chat session coordinate' });
      return;
    }

    // A. Generate embedding for user query
    let queryVector: number[] = [];
    try {
      queryVector = await embedContentWithFallback(userQuery);
    } catch (err: any) {
      console.error('Error creating query vector:', err);
      res.status(500).json({ error: 'Failed to generate search vector for query: ' + err.message });
      return;
    }

    if (queryVector.length === 0) {
      res.status(500).json({ error: 'Model failed to produce valid query search vector' });
      return;
    }

    // B. Resolve context documents and their names
    interface LoadedChunk {
      documentId: string;
      documentName: string;
      text: string;
      embedding: number[];
      index: number;
    }

    const docReferenceMap = new Map<string, string>();
    const loadedChunks: LoadedChunk[] = [];

    if (documentId) {
      // Read specific document
      const docSnap = await getDoc(doc(db, 'documents', documentId));
      if (docSnap.exists() && docSnap.data().userId === userUid) {
        const docData = docSnap.data();
        docReferenceMap.set(documentId, docData.name);

        // Fetch chunks of this document
        const chunksResult = await getDocs(collection(db, 'documents', documentId, 'chunks'));
        chunksResult.forEach((chunksSnap) => {
          const chunkData = chunksSnap.data();
          loadedChunks.push({
            documentId,
            documentName: docData.name,
            text: chunkData.text,
            embedding: chunkData.embedding || [],
            index: chunkData.index
          });
        });
      }
    } else {
      // Query across all documents uploaded by user
      const docsQuery = query(collection(db, 'documents'), where('userId', '==', userUid));
      const docsSnap = await getDocs(docsQuery);
      
      const docIds: string[] = [];
      docsSnap.forEach((docSnap) => {
        const docData = docSnap.data();
        docReferenceMap.set(docSnap.id, docData.name);
        docIds.push(docSnap.id);
      });

      // Load all chunks concurrently
      const chunksFetchPromises = docIds.map(async (dId) => {
        const chunksResult = await getDocs(collection(db, 'documents', dId, 'chunks'));
        const docName = docReferenceMap.get(dId) || '';
        chunksResult.forEach((chunkSnap) => {
          const chunkData = chunkSnap.data();
          loadedChunks.push({
            documentId: dId,
            documentName: docName,
            text: chunkData.text,
            embedding: chunkData.embedding || [],
            index: chunkData.index
          });
        });
      });
      await Promise.all(chunksFetchPromises);
    }

    if (loadedChunks.length === 0) {
      // Ask Gemini without grounding if no document indexed
      const fallbackPrompt = `The user asked: "${userQuery}". Currently, they have no documents uploaded or selected. Promptly explain to them that they must upload/select a document, then answer their question directly using your general knowledge:`;
      const fallbackResponse = await generateContentWithFallback({
        contents: fallbackPrompt
      });

      const userTextId = 'msg_user_' + Math.random().toString(36).substring(2, 15);
      const userMsgRef = doc(db, 'chats', sessionId, 'messages', userTextId);
      await setDoc(userMsgRef, {
        id: userTextId,
        sessionId,
        userId: userUid,
        role: 'user',
        text: userQuery,
        createdAt: Timestamp.now()
      });

      const modelTextId = 'msg_model_' + Math.random().toString(36).substring(2, 15);
      const modelMsgRef = doc(db, 'chats', sessionId, 'messages', modelTextId);
      await setDoc(modelMsgRef, {
        id: modelTextId,
        sessionId,
        userId: userUid,
        role: 'model',
        text: fallbackResponse.text || '',
        createdAt: Timestamp.now(),
        sourceChunks: []
      });

      res.json({
        answer: (fallbackResponse.text || '') + "\n\n*(Note: You do not have any grounded document indexed. Please upload document details to query them efficiently.)*",
        sources: []
      });
      return;
    }

    // C. Evaluate similarity metrics on chunks
    const chunkScores = loadedChunks.map(chunk => {
      const similarity = cosineSimilarity(queryVector, chunk.embedding);
      return {
        ...chunk,
        similarity
      };
    }).filter(c => c.similarity > 0.05); // Filter noise thresholds

    // Sort by descending score
    chunkScores.sort((a, b) => b.similarity - a.similarity);

    // Pick top elements (max 4 to conserve context tokens and target quality answers)
    const topHits = chunkScores.slice(0, 4);

    // Build the robust Context-grounded RAG System Prompt
    let contextBlobs = '';
    topHits.forEach((hit, idx) => {
      contextBlobs += `\n[Reference #${idx + 1} - File: "${hit.documentName}"]\n${hit.text}\n---\n`;
    });

    const ragSystemPrompt = `You are an expert Retrieval-Augmented Synthesis agent.
Answer the user's focus query relying primarily on the grounded context citations provided.

Context citations gathered from user documents:
=========================================
${contextBlobs}
=========================================

Instructions:
1. Conduct exact, detailed extraction from the text block.
2. If the answer cannot be confidently answered or isn't contained within the reference block, attempt to answer concisely while explicitly adding that the cited documents do not contain full details.
3. Be helpful, clear, humble, and thorough. Cite file titles in your answer where appropriate.

User Query: "${userQuery}"`;

    // Query Gemini 3.5 Flash Model (best combination of cheap, fast, and high quality context)
    const response = await generateContentWithFallback({
      contents: ragSystemPrompt
    });

    const answerText = response.text || "Pardon, I could not generate a response.";

    // D. Write logs into Chat Messages Firestore subcollection for history
    const userMsgId = 'msg_user_' + Math.random().toString(36).substring(2, 15);
    const userMsgRef = doc(db, 'chats', sessionId, 'messages', userMsgId);
    await setDoc(userMsgRef, {
      id: userMsgId,
      sessionId,
      userId: userUid,
      role: 'user',
      text: userQuery,
      createdAt: Timestamp.now()
    });

    const sourceMetadata = topHits.map((h) => ({
      documentId: h.documentId,
      documentName: h.documentName,
      text: h.text,
      similarity: Number(h.similarity.toFixed(4))
    }));

    const modelMsgId = 'msg_model_' + Math.random().toString(36).substring(2, 15);
    const modelMsgRef = doc(db, 'chats', sessionId, 'messages', modelMsgId);
    await setDoc(modelMsgRef, {
      id: modelMsgId,
      sessionId,
      userId: userUid,
      role: 'model',
      text: answerText,
      createdAt: Timestamp.now(),
      sourceChunks: sourceMetadata
    });

    // Update active Chat Session time metrics
    const chatSessionRef = doc(db, 'chats', sessionId);
    await setDoc(chatSessionRef, {
      updatedAt: new Date().toISOString()
    }, { merge: true });

    res.json({
      answer: answerText,
      sources: sourceMetadata
    });
  } catch (error: any) {
    console.error('Error in QA document querying handler:', error);
    res.status(500).json({ error: error.message || 'Internal server error performing document reasoning retrieval' });
  }
});

// Serve frontend build static files & configure HMR Vite middleware
async function setupVite() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`RAG backend platform fully operational on port ${PORT}`);
  });
}

setupVite();
