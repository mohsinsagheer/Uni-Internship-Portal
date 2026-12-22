import { useCallback, useEffect, useState } from 'react'

const pages = {
  student: ['templates', 'submissions'],
  supervisor: ['my_students', 'sign_queue', 'templates'],
  incharge: ['allocation', 'fully_endorsed', 'template_manager', 'incharge_signatures'],
  hod: ['faculty_workload', 'department_students', 'fully_endorsed'],
}

export function tabFor(role, path) {
  const [, section, tab] = path.split('/')
  return section === role && (tab === 'directives' || pages[role]?.includes(tab)) ? tab : 'dashboard'
}

export function usePortalTab(role) {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const sync = () => setPath(window.location.pathname)
    window.addEventListener('popstate', sync)
    return () => window.removeEventListener('popstate', sync)
  }, [])
  const navigate = useCallback(tab => {
    const next = '/' + role + '/' + tab
    if (window.location.pathname !== next) window.history.pushState(null, '', next)
    setPath(next)
    window.scrollTo(0, 0)
  }, [role])
  return [tabFor(role, path), navigate]
}
