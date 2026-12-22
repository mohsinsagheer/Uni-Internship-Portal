import { usePortal } from '../../context/PortalContext';
import React, { useState, useEffect } from 'react';
import {
  UploadCloud,
  CheckCircle2,
  X,
  Stamp,
  AlertCircle,
  FileSignature
} from 'lucide-react';

export default function SignatureModal({
  isOpen,
  onClose,
  signerRole = 'student',
  targetStudent,
  documentTitle = 'Internship Document',
  onSaveSignature
}) {
  const { currentUser } = usePortal();
  const [saving, setSaving] = useState(false);
  // For faculty/incharge/hod upload
  const [signatureMode, setSignatureMode] = useState('generated'); // 'generated' or 'upload'
  const [uploadedImagePreview, setUploadedImagePreview] = useState(null);
  const [officialStampPreset, setOfficialStampPreset] = useState(null);
  const [showGeneratedStampPreview, setShowGeneratedStampPreview] = useState(false);
  const [verificationNote, setVerificationNote] = useState('');
  const [validationMessage, setValidationMessage] = useState('');

  // Lock students strictly to draw mode
  const isStudent = signerRole === 'student';

  useEffect(() => {
    if (isStudent) {
      setSignatureMode('generated');
    }
    setShowGeneratedStampPreview(false);
    setOfficialStampPreset(null);
    setUploadedImagePreview(null);
  }, [isStudent, isOpen]);

  if (!isOpen) return null;

  // Image file upload handler for faculty/incharge/hod
  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 2097152) {
      setValidationMessage('Choose a PNG, JPEG or WebP image up to 2 MB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      setUploadedImagePreview(event.target.result);
      setOfficialStampPreset(null);
      setShowGeneratedStampPreview(false);
    };
    reader.readAsDataURL(file);
  };

  const selectStaffPreset = () => {
    const canvas = window.document.createElement('canvas');
    canvas.width = 720;
    canvas.height = 220;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 720, 220);
    ctx.strokeStyle = '#002147';
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, 708, 208);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#002147';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('CUI  ·  ' + currentUser.campusId.toUpperCase() + '  ·  ' + signerRole.toUpperCase(), 360, 56);
    ctx.font = 'bold 42px serif';
    ctx.fillText(currentUser.name, 360, 119, 650);
    ctx.font = '23px sans-serif';
    ctx.fillText([currentUser.regNo, new Date().toLocaleDateString('en-GB')].filter(Boolean).join('  ·  '), 360, 171, 650);
    setOfficialStampPreset(canvas.toDataURL('image/png'));
    setShowGeneratedStampPreview(true);
  };

  const submit = async signature => {
    if (saving) return;
    if (!signature && !verificationNote.trim()) return setValidationMessage('Describe the correction needed.');
    setSaving(true);
    try {
      if (!await onSaveSignature(signature, verificationNote)) setValidationMessage('Action was not confirmed. Check the document status and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleSave = () => {
    let finalSignatureUrl = null;
    setValidationMessage('');

    if (signatureMode === 'generated') {
      finalSignatureUrl = officialStampPreset;
      if (!finalSignatureUrl) {
        setValidationMessage(isStudent ? 'Please generate the student stamp before confirming.' : 'Please generate the official stamp before confirming.');
        return;
      }
    } else {
      finalSignatureUrl = uploadedImagePreview;
      if (!finalSignatureUrl) {
        setValidationMessage(isStudent ? 'Students cannot upload a signature image. Please use the generated stamp.' : 'Please upload a generated signature image or official stamp before confirming.');
        return;
      }
    }

    submit(finalSignatureUrl);
  };

  const getRoleTitle = () => {
    switch (signerRole) {
      case 'student':
        return 'Student submission stamp';
      case 'supervisor':
        return 'Faculty Supervisor Signature & Endorsement';
      case 'incharge':
        return 'Internship Incharge Verification Stamp';
      case 'hod':
        return 'Head of Department (HOD) Clearance Seal';
      default:
        return 'Sign Document';
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={getRoleTitle()} className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2 sm:p-4 overflow-y-auto">
      <div className="bg-white rounded-xl shadow-2xl border border-slate-300 w-full max-w-xl max-h-[96dvh] overflow-y-auto animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="bg-cui-navy text-white px-3 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between gap-2 border-b border-cui-gold">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileSignature className="w-5 h-5 text-cui-gold" />
            <div>
              <h3 className="font-bold text-xs sm:text-sm leading-tight text-white">
                {getRoleTitle()}
              </h3>
              <p className="text-[11px] text-slate-300">
                Document: <span className="font-semibold text-cui-gold">{documentTitle}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-300 hover:text-white p-1 rounded hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 sm:p-5 space-y-4">
          {/* Target Student Info Strip */}
          {targetStudent && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-xs">
              <div className="min-w-0 break-words">
                <span className="text-slate-500 font-medium">Student: </span>
                <span className="font-bold text-cui-navy">{targetStudent.name}</span>
                <span className="font-mono text-slate-600 ml-1.5 font-medium">({targetStudent.regNo})</span>
              </div>
              <div className="text-[11px] text-slate-500">
                Company: <span className="font-semibold text-slate-700">{targetStudent.internshipCompany || 'N/A'}</span>
              </div>
            </div>
          )}

          {/* Mode Switcher Tabs (Generated stamp is the approved method; handwritten drawing has been removed) */}
          <div className="flex border-b border-slate-200">
            <button
              onClick={() => {
                setSignatureMode('generated');
                if (!officialStampPreset) {
                  selectStaffPreset(signerRole);
                } else {
                  setShowGeneratedStampPreview(true);
                }
              }}
              className={`flex-1 py-2.5 text-xs font-bold border-b-2 flex items-center justify-center gap-2 transition-colors ${
                signatureMode === 'generated'
                  ? 'border-cui-navy text-cui-navy bg-blue-50/40'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}
            >
              <Stamp className="w-3.5 h-3.5 text-cui-gold" />
              {isStudent ? 'Generated Student Stamp' : 'Generated Official Stamp'}
            </button>

            {!isStudent && (
              <button
                onClick={() => {
                  setSignatureMode('upload');
                  setShowGeneratedStampPreview(false);
                  setOfficialStampPreset(null);
                }}
                className={`flex-1 py-2.5 text-xs font-bold border-b-2 flex items-center justify-center gap-2 transition-colors ${
                  signatureMode === 'upload'
                    ? 'border-cui-navy text-cui-navy bg-blue-50/40'
                    : 'border-transparent text-slate-500 hover:text-slate-700'
                }`}
              >
                <UploadCloud className="w-3.5 h-3.5 text-cui-gold" />
                Upload Stamp File
              </button>
            )}
          </div>

          {/* Special requirement banner for student */}
          {isStudent && (
            <div className="bg-amber-50 border border-amber-200 rounded-md p-2 text-xs flex items-start gap-2 text-amber-800">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">COMSATS Verification Rule:</span> Students can use only the generated institutional stamp. Handwritten signature and device upload are disabled.
              </div>
            </div>
          )}

          {/* Generated stamp mode for all roles */}
          {signatureMode === 'generated' && (
            <div className="space-y-3">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3">
                <div className="flex items-center justify-between mb-2 gap-3">
                  <span className="text-xs font-bold text-cui-navy flex items-center gap-1">
                    <Stamp className="w-3.5 h-3.5 text-cui-gold" />
                    {isStudent ? 'Generate Student Stamp' : `Quick Preset: Official ${signerRole.toUpperCase()} Digital Stamp`}
                  </span>
                  <button
                    type="button"
                    onClick={() => selectStaffPreset(signerRole)}
                    className="text-[11px] bg-cui-navy text-white px-2 py-0.5 rounded font-medium hover:bg-cui-navy-light transition-colors"
                  >
                    {isStudent ? 'Generate Stamp' : 'Generate Official Stamp'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500">
                  {isStudent
                    ? 'Automatically creates a valid verification stamp for the student record without allowing file uploads.'
                    : 'Creates a stamp using your profile and campus. The server records your approval time.'}
                </p>
              </div>

              {(officialStampPreset || showGeneratedStampPreview) && (
                <div className="border border-slate-200 rounded-lg p-3 bg-white flex flex-col items-center">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                    Active Stamp Preview
                  </span>
                  <img
                    src={officialStampPreset}
                    alt="Generated stamp preview"
                    className="max-h-24 object-contain border border-slate-100 p-1 rounded shadow-sm"
                  />
                </div>
              )}
            </div>
          )}

          {/* Upload mode: staff only */}
          {!isStudent && signatureMode === 'upload' && (
            <div className="space-y-3">
              <div className="text-xs text-slate-600 font-medium">
                As <span className="font-bold text-cui-navy capitalize">{signerRole}</span>, you may upload a generated signature image or revert to the institution’s official stamp.
              </div>

              <div className="border-2 border-dashed border-slate-300 rounded-lg p-4 bg-slate-50 text-center hover:bg-blue-50/50 transition-colors">
                <input
                  type="file"
                  id="sig-upload"
                  accept="image/png, image/jpeg, image/webp"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <label
                  htmlFor="sig-upload"
                  className="cursor-pointer flex flex-col items-center justify-center"
                >
                  <UploadCloud className="w-8 h-8 text-cui-navy mb-1.5" />
                  <span className="text-xs font-bold text-cui-navy">Upload Generated Signature Image</span>
                  <span className="text-[11px] text-slate-500 mt-0.5">PNG, JPEG or WebP up to 2 MB</span>
                  <span className="mt-2 px-3 py-1 bg-white border border-slate-300 rounded text-xs font-semibold text-slate-700 shadow-sm hover:bg-slate-50">
                    Browse Files
                  </span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSignatureMode('generated');
                  if (!officialStampPreset) {
                    selectStaffPreset(signerRole);
                  } else {
                    setShowGeneratedStampPreview(true);
                  }
                }}
                className="text-[11px] bg-cui-navy text-white px-2 py-1 rounded font-medium hover:bg-cui-navy-light transition-colors"
              >
                Use Generated Stamp
              </button>

              {(uploadedImagePreview || (showGeneratedStampPreview && officialStampPreset)) && (
                <div className="border border-slate-200 rounded-lg p-3 bg-white flex flex-col items-center">
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                    Active Signature / Stamp Preview
                  </span>
                  <img
                    src={uploadedImagePreview || officialStampPreset}
                    alt="Signature preview"
                    className="max-h-24 object-contain border border-slate-100 p-1 rounded shadow-sm"
                  />
                </div>
              )}
            </div>
          )}

          {/* Optional Endorsement Note (For Faculty, Incharge, HOD) */}
          {!isStudent && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Official Feedback / Endorsement Remarks:
              </label>
              <input
                type="text"
                value={verificationNote}
                onChange={(e) => setVerificationNote(e.target.value)}
                placeholder="e.g. Industry logbook verified. Performance satisfies CUI requirements."
                className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-1 focus:ring-cui-navy text-slate-800"
              />
            </div>
          )}

          {validationMessage && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{validationMessage}</span>
            </div>
          )}
        </div>

        {/* Footer actions */}
        <div className="bg-slate-50 px-5 py-3 border-t border-slate-200 flex items-center justify-between">
          <button
            onClick={onClose}
            className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-200 rounded transition-colors"
          >
            Cancel
          </button>

          {!isStudent && (
            <button disabled={saving} onClick={() => submit(null)} className="rounded px-3 py-2 text-xs font-bold text-amber-900 bg-amber-100">
              Return for correction
            </button>
          )}
          <button
            disabled={saving}
            onClick={handleSave}
            className="px-4 py-1.5 bg-cui-navy hover:bg-cui-navy-light text-white text-xs font-bold rounded shadow transition-colors flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4 text-cui-gold" />
            <span>{saving ? 'Saving…' : 'Confirm and sign'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
