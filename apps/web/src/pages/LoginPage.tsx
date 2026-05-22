import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../services/api';
import { useAuthStore } from '../store/authStore';

export default function LoginPage() {
  const navigate = useNavigate();
  const [isRegister, setIsRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (isRegister) {
        await authApi.register({ username, password, nickname: nickname || undefined });
      }
      const res = await authApi.login({ username, password });
      const { token, user } = res.data;
      useAuthStore.getState().setAuth(token, user);
      navigate('/');
    } catch (err: any) {
      setError(err.response?.data?.error || '操作失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full relative flex items-center justify-center overflow-hidden bg-[#f4f5f6]">
      {/* Dynamic ambient glow spots in the background */}
      <div className="absolute top-[-20%] left-[-10%] w-[50vw] h-[50vw] rounded-full bg-blue-200/40 blur-[100px] animate-glow-slow pointer-events-none" />
      <div className="absolute bottom-[-15%] right-[-10%] w-[45vw] h-[45vw] rounded-full bg-purple-200/30 blur-[100px] animate-glow-medium pointer-events-none" />
      <div className="absolute top-[30%] right-[10%] w-[30vw] h-[30vw] rounded-full bg-indigo-100/30 blur-[90px] animate-glow-slow pointer-events-none" />

      {/* Main card panel */}
      <div className="glass-panel w-full max-w-[420px] px-8 py-10 rounded-2xl shadow-[0_20px_50px_rgba(31,35,41,0.06)] border border-white/40 relative z-10 transition-transform duration-300 hover:-translate-y-0.5">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 mx-auto mb-4 bg-gradient-to-tr from-[#3370ff] to-[#4e83ff] rounded-2xl flex items-center justify-center shadow-[0_8px_16px_rgba(51,112,255,0.2)]">
            <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M8.625 12a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H8.25m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0H12m4.125 0a.375.375 0 11-.75 0 .375.375 0 01.75 0zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 01-2.555-.337A5.972 5.972 0 015.41 20.97a5.969 5.969 0 01-.474-.065 4.48 4.48 0 00.978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25z" />
            </svg>
          </div>
          <h1 className="text-[22px] font-bold text-[#1f2329] tracking-tight">
            AgentHub IM
          </h1>
          <p className="text-xs text-[#646a73] mt-2">字节跳动风格 AI 协作工作台</p>
        </div>

        {/* Form Selector Tabs (Lark Style) */}
        <div className="flex bg-[#f2f3f5] p-1 rounded-xl mb-6" role="tablist">
          <div
            role="tab"
            aria-selected={!isRegister}
            onClick={() => { setIsRegister(false); setError(''); }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-lg text-center transition-all duration-200 cursor-pointer select-none ${
              !isRegister
                ? 'bg-white text-[#3370ff] shadow-sm font-semibold'
                : 'text-[#646a73] hover:text-[#1f2329]'
            }`}
          >
            密码登录
          </div>
          <div
            role="tab"
            aria-selected={isRegister}
            onClick={() => { setIsRegister(true); setError(''); }}
            className={`flex-1 py-1.5 text-xs font-medium rounded-lg text-center transition-all duration-200 cursor-pointer select-none ${
              isRegister
                ? 'bg-white text-[#3370ff] shadow-sm font-semibold'
                : 'text-[#646a73] hover:text-[#1f2329]'
            }`}
          >
            新账号注册
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          data-testid={isRegister ? 'register-form' : 'login-form'}
          className="space-y-4"
        >
          {isRegister && (
            <div className="space-y-1">
              <label className="block text-xs font-semibold text-[#646a73] tracking-wide">昵称</label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                className="w-full px-3.5 py-2.5 feishu-input text-sm"
                placeholder="可选"
              />
            </div>
          )}

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#646a73] tracking-wide">用户名</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 feishu-input text-sm"
              placeholder="请输入用户名"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#646a73] tracking-wide">密码</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="w-full px-3.5 py-2.5 feishu-input text-sm"
              placeholder="请输入密码"
            />
          </div>

          {error && (
            <div className="text-xs font-medium text-red-600 bg-red-50/80 border border-red-100/60 px-3.5 py-2.5 rounded-lg">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#3370ff] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#4e83ff] active:bg-[#2559df] disabled:opacity-50 disabled:cursor-not-allowed transition-all active:scale-[0.98] shadow-[0_4px_12px_rgba(51,112,255,0.15)] flex items-center justify-center gap-1.5 mt-6"
          >
            {loading && (
              <svg className="animate-spin h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
            )}
            <span>{loading ? '处理中...' : isRegister ? '注册' : '登录'}</span>
          </button>
        </form>

        {/* e2e compatible switch links */}
        <div className="mt-6 text-center text-xs text-[#646a73]">
          {isRegister ? (
            <>
              已有账号？{' '}
              <span
                role="link"
                onClick={() => { setIsRegister(false); setError(''); }}
                className="text-[#3370ff] font-semibold hover:underline bg-transparent border-0 cursor-pointer select-none"
              >
                去登录
              </span>
            </>
          ) : (
            <>
              还没有账号？{' '}
              <span
                role="link"
                onClick={() => { setIsRegister(true); setError(''); }}
                className="text-[#3370ff] font-semibold hover:underline bg-transparent border-0 cursor-pointer select-none"
              >
                去注册
              </span>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

