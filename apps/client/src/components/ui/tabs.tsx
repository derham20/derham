import { Tabs as BuiTabs, TabList, Tab } from "@/components/base/tabs/tabs";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef } from "react";

interface Tab {
  id: string;
  label: string;
  hidden?: boolean;
}

interface UseTabsOptions {
  tabs: Tab[];
  searchParam?: string;
  defaultTab?: string;
}

export function useTabs({
  tabs,
  searchParam = "tab",
  defaultTab,
}: UseTabsOptions) {
  const navigate = useNavigate();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const search = (useSearch as any)({
    strict: false,
    select: (s: Record<string, unknown>) => s,
  });
  const activeTab =
    (search?.[searchParam] as string) || defaultTab || tabs[0]?.id;

  const setActiveTab = (
    tabId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    additionalSearch?: Record<string, any>
  ) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (navigate as any)({
      search: (prev: Record<string, unknown>) => ({
        ...prev,
        [searchParam]: tabId,
        ...(additionalSearch || {}),
      }),
    });
  };

  return {
    activeTab,
    setActiveTab,
  };
}

interface TabsProps {
  tabs: Tab[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  children: React.ReactNode;
}

/** Page-level tabs on BoardUI's underline tabs (React Aria: arrow keys, roving focus).
 *  Same props as before, so callers didn't change. */
export function Tabs({ tabs, activeTab, onTabChange, children }: TabsProps) {
  const visible = tabs.filter((tab) => !(tab.hidden && tab.id !== activeTab));
  return (
    <BuiTabs selectedKey={activeTab} onSelectionChange={(key) => onTabChange(String(key))}>
      <div className="-mt-2 mb-3 overflow-x-auto">
        <TabList aria-label="Sections">
          {visible.map((tab) => (
            <Tab key={tab.id} id={tab.id}>
              {tab.label}
            </Tab>
          ))}
        </TabList>
      </div>
      {children}
    </BuiTabs>
  );
}

interface TabContentProps {
  value: string;
  activeTab: string;
  children: React.ReactNode;
}

export function TabContent({ value, activeTab, children }: TabContentProps) {
  const hasChangedRef = useRef(false);
  const prevActiveTabRef = useRef(activeTab);

  useEffect(() => {
    if (prevActiveTabRef.current !== activeTab) {
      hasChangedRef.current = true;
      prevActiveTabRef.current = activeTab;
    }
  }, [activeTab]);

  return (
    <div className="overflow-x-hidden overflow-y-visible">
      <AnimatePresence mode="popLayout">
        {value === activeTab && (
          <motion.div
            key={value}
            initial={hasChangedRef.current ? { opacity: 0, x: 600 } : false}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -600 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
