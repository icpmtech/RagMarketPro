import React, { useState, useEffect } from 'react';
import { 
  FileText, 
  UploadCloud, 
  Trash2, 
  CheckCircle, 
  AlertTriangle, 
  Loader2, 
  Database,
  FileCode,
  FileSpreadsheet,
  Eye,
  X,
  Search,
  Copy,
  Check,
  Calendar,
  Sparkles
} from 'lucide-react';
import { collection, onSnapshot, query, where, deleteDoc, doc, getDocs } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { UserDocument } from '../types';
import { motion, AnimatePresence } from 'motion/react';

interface DocumentManagerProps {
  userId: string;
  selectedDocId: string | null;
  onSelectDoc: (docId: string | null) => void;
}

export default function DocumentManager({ userId, selectedDocId, onSelectDoc }: DocumentManagerProps) {
  const [documents, setDocuments] = useState<UserDocument[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<string | null>(null);

  // Document preview modal states
  const [previewDoc, setPreviewDoc] = useState<UserDocument | null>(null);
  const [chunks, setChunks] = useState<{ id: string; text: string; index: number }[]>([]);
  const [isLoadingChunks, setIsLoadingChunks] = useState(false);
  const [errorLoadingChunks, setErrorLoadingChunks] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [viewMode, setViewMode] = useState<'chunks' | 'continuous'>('chunks');
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [copiedFull, setCopiedFull] = useState(false);

  // Fetch chunks when preview is requested
  useEffect(() => {
    if (!previewDoc) {
      setChunks([]);
      return;
    }

    setIsLoadingChunks(true);
    setErrorLoadingChunks(null);
    setSearchTerm('');

    const fetchChunks = async () => {
      try {
        const chunksCollectionRef = collection(db, 'documents', previewDoc.id, 'chunks');
        const qSnap = await getDocs(chunksCollectionRef);
        const chunkList: { id: string; text: string; index: number }[] = [];

        qSnap.forEach((snap) => {
          const data = snap.data();
          chunkList.push({
            id: snap.id,
            text: data.text || '',
            index: typeof data.index === 'number' ? data.index : 0
          });
        });

        // Sort in order
        chunkList.sort((a, b) => a.index - b.index);
        setChunks(chunkList);
      } catch (err: any) {
        console.error("Error fetching doc chunks:", err);
        setErrorLoadingChunks(err.message || "Failed to retrieve doc pieces from index database");
        handleFirestoreError(err, OperationType.LIST, `documents/${previewDoc.id}/chunks`);
      } finally {
        setIsLoadingChunks(false);
      }
    };

    fetchChunks();
  }, [previewDoc]);

  // Copy helpers
  const copyChunkToClipboard = (text: string, index: number) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(index);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const copyFullContentToClipboard = () => {
    const fullText = chunks.map(c => c.text).join('\n\n');
    navigator.clipboard.writeText(fullText);
    setCopiedFull(true);
    setTimeout(() => setCopiedFull(false), 2000);
  };

  // Filter chunks based on modal searchTerm
  const filteredChunks = chunks.filter(c => 
    c.text.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Load user's uploaded documents in real-time
  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'documents'),
      where('userId', '==', userId)
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const docsList: UserDocument[] = [];
      snapshot.forEach((snap) => {
        docsList.push(snap.data() as UserDocument);
      });
      // Sort by newest uploadedAt
      docsList.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime());
      setDocuments(docsList);
    }, (error) => {
      console.error("Error loading documents:", error);
      handleFirestoreError(error, OperationType.LIST, 'documents');
    });

    return () => unsubscribe();
  }, [userId]);

  // Handle drag configurations
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  // Upload file utility
  const uploadFile = async (file: File) => {
    const allowedExtensions = ['.txt', '.md', '.markdown', '.json', '.csv', '.pdf'];
    const fileExtension = file.name.substring(file.name.lastIndexOf('.')).toLowerCase();
    
    if (!allowedExtensions.includes(fileExtension) && file.type !== 'application/pdf') {
      setUploadError("Invalid file type. Supported extensions: .txt, .md, .csv, .json, .pdf");
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setUploadError("File exceeds maximum allowable size of 8MB.");
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setUploadSuccess(null);

    const formData = new FormData();
    formData.append('file', file);

    try {
      const response = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: {
          'x-user-uid': userId
        },
        body: formData
      });

      if (!response.ok) {
        let errorMessage = 'Server rejected file upload';
        try {
          const contentType = response.headers.get('content-type');
          if (contentType && contentType.includes('application/json')) {
            const errorData = await response.json();
            errorMessage = errorData.error || errorMessage;
          } else {
            const textHTML = await response.text();
            if (textHTML.includes('<pre>')) {
              const matched = textHTML.match(/<pre>([\s\S]*?)<\/pre>/);
              errorMessage = matched ? matched[1].trim() : textHTML.substring(0, 500);
            } else {
              errorMessage = textHTML.substring(0, 300) || `HTTP Error ${response.status}: ${response.statusText}`;
            }
          }
        } catch (parseErr) {
          errorMessage = `HTTP error ${response.status}: ${response.statusText || 'Unknown error'}`;
        }
        throw new Error(errorMessage);
      }

      const data = await response.json();
      setUploadSuccess(`"${file.name}" indexed successfully into ${data.document.chunkCount} semantic chunks!`);
      
      // Auto-select the newly uploaded document
      if (data.document && data.document.id) {
        onSelectDoc(data.document.id);
      }
    } catch (err: any) {
      console.error("Upload error:", err);
      setUploadError(err.message || "Failed to communicate with RAG index server");
    } finally {
      setIsUploading(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      await uploadFile(e.dataTransfer.files[0]);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      await uploadFile(e.target.files[0]);
    }
  };

  // Safe cascading delete of Document and Chunks
  const handleDeleteDoc = async (docId: string, docName: string) => {
    if (!window.confirm(`Are you sure you want to delete and wipe "${docName}" from the RAG index database?`)) {
      return;
    }

    setIsDeleting(docId);
    try {
      // 1. Fetch all child chunks references
      const chunksCollectionRef = collection(db, 'documents', docId, 'chunks');
      let chunksQuerySnapshot;
      try {
        chunksQuerySnapshot = await getDocs(chunksCollectionRef);
      } catch (err: any) {
        handleFirestoreError(err, OperationType.LIST, `documents/${docId}/chunks`);
        throw err;
      }
      
      // 2. Delete all sub-indexed chunks
      const deletePromises: Promise<void>[] = [];
      chunksQuerySnapshot.forEach((chunkSnap) => {
        const path = `documents/${docId}/chunks/${chunkSnap.id}`;
        deletePromises.push(
          deleteDoc(doc(db, 'documents', docId, 'chunks', chunkSnap.id)).catch(err => {
            handleFirestoreError(err, OperationType.DELETE, path);
            throw err;
          })
        );
      });
      await Promise.all(deletePromises);

      // 3. Delete parent Document metadata
      const docPath = `documents/${docId}`;
      try {
        await deleteDoc(doc(db, 'documents', docId));
      } catch (err: any) {
        handleFirestoreError(err, OperationType.DELETE, docPath);
        throw err;
      }

      if (selectedDocId === docId) {
        onSelectDoc(null);
      }
    } catch (err: any) {
      console.error("Failed deleting document:", err);
      alert("Error removing document: " + err.message);
    } finally {
      setIsDeleting(null);
    }
  };

  // Helper file size conversion formatter
  const formatBytes = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Helper document type icon resolver
  const getFileIcon = (type: string, name: string) => {
    const ext = name.split('.').pop()?.toLowerCase();
    if (ext === 'json') {
      return <div className="w-8 h-8 bg-purple-50 text-purple-600 rounded flex items-center justify-center text-[10px] font-bold shrink-0">JSON</div>;
    }
    if (ext === 'csv') {
      return <div className="w-8 h-8 bg-emerald-50 text-emerald-600 rounded flex items-center justify-center text-[10px] font-bold shrink-0">CSV</div>;
    }
    if (ext === 'pdf') {
      return <div className="w-8 h-8 bg-red-50 text-red-600 rounded flex items-center justify-center text-[10px] font-bold shrink-0">PDF</div>;
    }
    if (ext === 'md' || ext === 'markdown') {
      return <div className="w-8 h-8 bg-amber-50 text-amber-600 rounded flex items-center justify-center text-[10px] font-bold shrink-0">MD</div>;
    }
    return <div className="w-8 h-8 bg-indigo-50 text-indigo-600 rounded flex items-center justify-center text-[10px] font-bold shrink-0">TXT</div>;
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl border border-slate-200 shadow-sm" id="document_manager_block">
      <div className="p-6 border-b border-slate-100">
        <h2 className="text-lg font-semibold text-slate-800 flex items-center gap-2">
          <Database className="w-5 h-5 text-indigo-600" />
          RAG Knowledge Base
        </h2>
        <p className="text-slate-500 text-xs mt-1">
          Upload intelligence source documents. Your RAG system chunks, embeds, and queries them semantically using Gemini 3.5 Flash.
        </p>
      </div>

      <div className="p-6 flex-1 overflow-y-auto space-y-6">
        {/* DRAG AND DROP AREA */}
        <div 
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          className={`relative border-2 border-dashed rounded-xl p-8 flex flex-col items-center justify-center transition-all duration-200 cursor-pointer ${
            dragActive 
              ? "border-indigo-500 bg-indigo-50/40 scale-[0.99]" 
              : "border-slate-200 hover:border-indigo-400 hover:bg-slate-50/50"
          }`}
          onClick={() => document.getElementById('file_input_selector')?.click()}
          id="drop_zone_uploader"
        >
          <input 
            type="file" 
            id="file_input_selector" 
            className="hidden" 
            onChange={handleFileInputChange}
            accept=".txt,.md,.markdown,.json,.csv,.pdf"
          />
          
          <div className="bg-indigo-50 p-4 rounded-full text-indigo-600 mb-3 hover:scale-105 transition-transform">
            {isUploading ? (
              <Loader2 className="w-8 h-8 animate-spin text-indigo-600" />
            ) : (
              <UploadCloud className="w-8 h-8" />
            )}
          </div>

          {isUploading ? (
            <div className="text-center">
              <p className="text-sm font-semibold text-slate-700 animate-pulse">Analyzing document text...</p>
              <p className="text-xs text-slate-500 mt-1">Computing floating-point embeddings (768-D vectors)...</p>
            </div>
          ) : (
            <div className="text-center">
              <p className="text-sm font-medium text-slate-700">
                Drag & drop or <span className="text-indigo-600 font-semibold underline">browse documents</span>
              </p>
              <p className="text-xs text-slate-400 mt-2">
                Supports PDF, TXT, MD, CSV, JSON (up to 8MB)
              </p>
            </div>
          )}
        </div>

        {/* FEEDBACK LABELS */}
        {uploadError && (
          <div className="bg-rose-50 border border-rose-100 rounded-xl p-4 flex items-start gap-3 mt-3 animate-fade-in" id="error_alert">
            <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-rose-800">Failed upload and indexing pipeline</p>
              <p className="text-xs text-rose-600 mt-0.5">{uploadError}</p>
            </div>
          </div>
        )}

        {uploadSuccess && (
          <div className="bg-emerald-50 border border-emerald-100 rounded-xl p-4 flex items-start gap-3 mt-3 animate-fade-in" id="success_alert">
            <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-emerald-800">Success</p>
              <p className="text-xs text-emerald-600 mt-0.5">{uploadSuccess}</p>
            </div>
          </div>
        )}

        {/* DOCUMENT CLOUD INDEX LIST */}
        <div className="space-y-3">
          <div className="flex justify-between items-center px-1">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Indexed Documents ({documents.length})
            </span>
            {selectedDocId && (
              <button 
                onClick={() => onSelectDoc(null)}
                className="text-xs font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
              >
                Clear selection
              </button>
            )}
          </div>

          {documents.length === 0 ? (
            <div className="border border-dashed border-slate-100 rounded-xl p-8 text-center text-slate-400 text-sm">
              No index sources found. Upload files above to build your secure semantic vector search index!
            </div>
          ) : (
            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {documents.map((docItem) => {
                const isSelected = selectedDocId === docItem.id;
                return (
                  <div 
                    key={docItem.id}
                    className={`group flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer ${
                      isSelected 
                        ? 'bg-indigo-50 border-indigo-200 ring-1 ring-indigo-100/30' 
                        : 'bg-white border-slate-150 hover:bg-slate-50 hover:border-slate-350'
                    }`}
                    onClick={() => onSelectDoc(isSelected ? null : docItem.id)}
                  >
                    <div className="flex items-center gap-3 truncate flex-1 min-w-0">
                      {getFileIcon(docItem.type, docItem.name)}
                      <div className="truncate flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-700 truncate">{docItem.name}</p>
                        <div className="flex items-center gap-2 mt-0.5 text-[10px] text-slate-400 font-mono">
                          <span>{formatBytes(docItem.size)}</span>
                          <span>•</span>
                          <span className="text-indigo-600 font-semibold">{docItem.chunkCount} vectors</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 ml-2 shrink-0">
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewDoc(docItem);
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-all opacity-100 sm:opacity-0 group-hover:opacity-100"
                        title="Preview text chunks"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteDoc(docItem.id, docItem.name);
                        }}
                        disabled={isDeleting === docItem.id}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50/60 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-all"
                        title="Delete source document and indexed vectors"
                      >
                        {isDeleting === docItem.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Trash2 className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* KNOWLEDGE INDEX PREVIEW MODAL */}
      <AnimatePresence>
        {previewDoc && (
          <div 
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
            onClick={() => setPreviewDoc(null)}
            id="modal_overlay_wrapper"
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
              className="bg-white w-full max-w-4xl h-[80vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-slate-200"
              onClick={(e) => e.stopPropagation()}
              id="preview_modal_box"
            >
              {/* Modal Header */}
              <div className="p-6 border-b border-slate-150 bg-slate-50/50 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-2">
                      {previewDoc.name}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-mono flex items-center gap-2 mt-0.5">
                      <span>DOC ID: {previewDoc.id.substring(0, 12)}...</span>
                      <span>•</span>
                      <span className="flex items-center gap-1">
                        <Calendar className="w-3 h-3 text-slate-300" />
                        Uploaded {new Date(previewDoc.uploadedAt).toLocaleDateString()}
                      </span>
                    </p>
                  </div>
                </div>
                
                <button 
                  onClick={() => setPreviewDoc(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                  title="Close preview"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Modal Metadata / Quick Stats */}
              <div className="px-6 py-4 bg-white border-b border-slate-100 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-6">
                  <div>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block">Size on disk</span>
                    <span className="text-xs font-semibold text-slate-700 font-mono">{formatBytes(previewDoc.size)}</span>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block">Semantic Chunks</span>
                    <span className="text-xs font-semibold text-slate-700 font-mono">{previewDoc.chunkCount} parts</span>
                  </div>
                  <div>
                    <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest block">Indexed Vectors</span>
                    <span className="text-xs font-semibold text-emerald-600 font-mono flex items-center gap-1 font-bold">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      {previewDoc.chunkCount} active
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onSelectDoc(selectedDocId === previewDoc.id ? null : previewDoc.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      selectedDocId === previewDoc.id
                        ? 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-100'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {selectedDocId === previewDoc.id ? '🎯 RAG Focus Active' : '🎯 Enable RAG Search focus'}
                  </button>
                </div>
              </div>

              {/* Controls Section: Search & Tabs */}
              <div className="px-6 py-4 bg-slate-50/50 border-b border-slate-150 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                {/* Search Bar */}
                <div className="relative flex-1 max-w-md">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Search className="w-4 h-4" />
                  </div>
                  <input
                    type="text"
                    placeholder="Filter chunks in this document..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 text-xs bg-white text-slate-800 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500/10 focus:border-indigo-500 transition-all font-sans"
                  />
                  {searchTerm && (
                    <button 
                      onClick={() => setSearchTerm('')}
                      className="absolute inset-y-0 right-0 pr-3 flex items-center text-xs text-slate-400 hover:text-slate-600 font-sans"
                    >
                      Clear
                    </button>
                  )}
                </div>

                {/* View Mode Switching Tabs */}
                <div className="flex items-center gap-1.5 bg-slate-200/60 p-1 rounded-xl w-fit">
                  <button
                    onClick={() => setViewMode('chunks')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold select-none transition-all ${
                      viewMode === 'chunks'
                        ? 'bg-white text-slate-800 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Indexed Chunks
                  </button>
                  <button
                    onClick={() => setViewMode('continuous')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold select-none transition-all ${
                      viewMode === 'continuous'
                        ? 'bg-white text-slate-800 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    Continuous Readout
                  </button>
                </div>
              </div>

              {/* Chunks Content Viewport */}
              <div className="flex-1 overflow-y-auto p-6 bg-slate-50/30">
                {isLoadingChunks ? (
                  <div className="h-full flex flex-col items-center justify-center p-12 text-slate-400">
                    <Loader2 className="w-8 h-8 animate-spin text-indigo-600 mb-2" />
                    <p className="text-xs font-medium">Reconstructing semantic fragments from RAG schema...</p>
                  </div>
                ) : errorLoadingChunks ? (
                  <div className="p-6 bg-rose-50 border border-rose-100 rounded-2xl flex items-start gap-3">
                    <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0" />
                    <div>
                      <p className="text-xs font-semibold text-rose-800">Failed to load content chunks</p>
                      <p className="text-xs text-rose-600 mt-1">{errorLoadingChunks}</p>
                    </div>
                  </div>
                ) : chunks.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center p-12 text-center text-slate-400">
                    <p className="text-xs">No chunks loaded. This document might have failed vectorization.</p>
                  </div>
                ) : viewMode === 'continuous' ? (
                  // Continuous flow readout
                  <div className="bg-white rounded-2xl border border-slate-200 p-8 shadow-sm">
                    <div className="whitespace-pre-wrap text-slate-700 text-xs leading-relaxed font-sans" id="continuous_preview_text">
                      {searchTerm 
                        ? filteredChunks.map(c => c.text).join('\n\n') 
                        : chunks.map(c => c.text).join('\n\n')
                      }
                    </div>
                  </div>
                ) : (
                  // Chunks list
                  <div className="space-y-4">
                    {filteredChunks.length === 0 ? (
                      <div className="text-center py-12 text-slate-400 text-xs font-sans">
                        No chunks match your filter query: "{searchTerm}"
                      </div>
                    ) : (
                      filteredChunks.map((chunk) => (
                        <div 
                          key={chunk.id} 
                          className="bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm hover:border-slate-300 transition-all"
                        >
                          {/* Chunk Header bar */}
                          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-150 flex justify-between items-center text-[10px] text-slate-500 font-mono">
                            <div className="flex items-center gap-2 font-bold">
                              <span className="text-indigo-650">VECTOR CHUNK #{chunk.index + 1}</span>
                              <span>•</span>
                              <span className="text-slate-405">{chunk.text.length} characters</span>
                            </div>
                            <button
                              onClick={() => copyChunkToClipboard(chunk.text, chunk.index)}
                              className="flex items-center gap-1.5 text-indigo-500 hover:text-indigo-700 font-semibold transition-colors"
                              title="Copy chunk payload text"
                            >
                              {copiedIndex === chunk.index ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-500" />
                                  <span className="text-emerald-500">Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                          {/* Chunk Body */}
                          <div className="p-4 whitespace-pro-wrap text-xs text-slate-700 leading-relaxed font-sans bg-white/50">
                            {chunk.text}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-slate-50/50 border-t border-slate-150 flex items-center justify-between">
                <button
                  disabled={chunks.length === 0}
                  onClick={copyFullContentToClipboard}
                  className="px-4 py-2 rounded-xl text-xs font-bold transition-all border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center gap-2 hover:border-slate-350 disabled:opacity-50"
                >
                  {copiedFull ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-500" />
                      <span className="text-emerald-600 font-bold">Full Text Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>Copy Full Document</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() => setPreviewDoc(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold transition-colors bg-slate-800 hover:bg-slate-900 text-white shadow-md shadow-slate-100"
                >
                  Close Preview
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
