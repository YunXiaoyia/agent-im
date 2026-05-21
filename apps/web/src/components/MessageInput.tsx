import { useState, useRef, useEffect } from 'react';
import { useChatStore } from '../store/chatStore';
import { sendMessage } from '../services/socket';

export default function MessageInput() {
  const [content, setContent] = useState('');
  const [showMention, setShowMention] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionIndex, setMentionIndex] = useState(0);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const currentThread = useChatStore((state) => state.currentThread);
  const users = useChatStore((state) => state.users);
  const agents = useChatStore((state) => state.agents);

  const allMentionables = [...users, ...agents].filter((u) => u.type !== 'SYSTEM');

  const filteredMentions = mentionQuery
    ? allMentionables.filter(
        (u) =>
          u.username.toLowerCase().includes(mentionQuery.toLowerCase()) ||
          (u.nickname && u.nickname.toLowerCase().includes(mentionQuery.toLowerCase()))
      )
    : allMentionables;

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionQuery]);

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setContent(value);

    const cursorPos = e.target.selectionStart;
    const beforeCursor = value.slice(0, cursorPos);
    const lastAt = beforeCursor.lastIndexOf('@');

    if (lastAt !== -1 && lastAt === beforeCursor.length - 1) {
      setShowMention(true);
      setMentionQuery('');
    } else if (lastAt !== -1 && !beforeCursor.slice(lastAt).includes(' ')) {
      setShowMention(true);
      setMentionQuery(beforeCursor.slice(lastAt + 1));
    } else {
      setShowMention(false);
      setMentionQuery('');
    }
  };

  const insertMention = (user: (typeof allMentionables)[0]) => {
    const cursorPos = inputRef.current?.selectionStart || content.length;
    const beforeCursor = content.slice(0, cursorPos);
    const lastAt = beforeCursor.lastIndexOf('@');
    const before = content.slice(0, lastAt);
    const after = content.slice(cursorPos);
    const newContent = `${before}@${user.username} ${after}`;
    setContent(newContent);
    setShowMention(false);
    setMentionQuery('');
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (showMention && filteredMentions.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIndex((i) => (i + 1) % filteredMentions.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIndex((i) => (i - 1 + filteredMentions.length) % filteredMentions.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(filteredMentions[mentionIndex]);
        return;
      }
      if (e.key === 'Escape') {
        setShowMention(false);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleSend = () => {
    if (!currentThread || !content.trim()) return;

    const mentionRegex = /@([a-zA-Z0-9_\-\u4e00-\u9fa5]+)/g;
    const mentions: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = mentionRegex.exec(content)) !== null) {
      const user = allMentionables.find((u) => u.username === m![1]);
      if (user) mentions.push(user.id);
    }

    sendMessage(
      currentThread.id,
      content.trim(),
      mentions.length > 0 ? mentions : undefined,
      `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    setContent('');
    setShowMention(false);
  };

  if (!currentThread) return null;

  return (
    <div className="p-4 border-t border-gray-200 bg-white relative">
      {showMention && filteredMentions.length > 0 && (
        <div
          className="absolute bottom-full left-4 mb-1 w-64 bg-white border border-gray-200 rounded-lg shadow-lg max-h-48 overflow-y-auto z-10"
          data-testid="mention-popup"
        >
          {filteredMentions.map((user, idx) => (
            <button
              key={user.id}
              onClick={() => insertMention(user)}
              className={`w-full text-left px-3 py-2 text-sm hover:bg-gray-100 ${
                idx === mentionIndex ? 'bg-blue-50' : ''
              }`}
            >
              <span className="font-medium">{user.nickname || user.username}</span>
              <span className="text-gray-400 ml-1">@{user.username}</span>
              {user.type === 'AGENT' && (
                <span className="ml-2 text-xs bg-purple-100 text-purple-700 px-1 rounded">智能体</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <textarea
          ref={inputRef}
          value={content}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          rows={2}
          data-testid="message-input"
          className="flex-1 px-3 py-2 border border-gray-300 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-blue-500"
          placeholder="输入消息... 使用 @ 提及用户或智能体"
        />
        <button
          onClick={handleSend}
          data-testid="send-btn"
          disabled={!content.trim()}
          className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          发送
        </button>
      </div>
    </div>
  );
}
