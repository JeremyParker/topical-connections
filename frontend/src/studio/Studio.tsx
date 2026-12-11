import { NavLink, Route, Routes, useParams } from "react-router-dom";
import type { Topic } from "../api";
import CategoryList from "./CategoryList";
import CategoryPage from "./CategoryPage";
import Games from "./Games";
import Overview from "./Overview";
import QueuePage from "./QueuePage";
import ReviewPage from "./ReviewPage";
import WordList from "./WordList";
import WordPage from "./WordPage";

const tab = ({ isActive }: { isActive: boolean }) =>
  `-mb-px border-b-2 py-2 ${isActive ? "border-accent font-semibold dark:border-accent-dark" : "border-transparent hover:border-stone-400"}`;

export default function Studio({ topic, isAdmin }: { topic: Topic; isAdmin: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-6">
      <nav
        aria-label="Studio"
        className="flex flex-wrap gap-x-6 gap-y-2 border-b border-stone-300 dark:border-stone-700"
      >
        <NavLink to="/studio" end className={tab}>
          Overview
        </NavLink>
        <NavLink to="/studio/categories" className={tab}>
          Categories
        </NavLink>
        <NavLink to="/studio/words" className={tab}>
          Words
        </NavLink>
        <NavLink to="/studio/games" className={tab}>
          Games
        </NavLink>
        {isAdmin && (
          <NavLink to="/studio/queue" className={tab}>
            Queue
          </NavLink>
        )}
      </nav>
      <Routes>
        <Route index element={<Overview />} />
        <Route path="categories" element={<CategoryList topic={topic} />} />
        <Route path="categories/:id" element={<KeyedCategory topic={topic} />} />
        <Route path="words" element={<WordList />} />
        <Route path="words/:id" element={<KeyedWord topic={topic} />} />
        <Route path="games" element={<Games isAdmin={isAdmin} />} />
        <Route path="games/:id" element={<KeyedReview topic={topic} />} />
        {isAdmin && <Route path="queue" element={<QueuePage />} />}
        <Route path="*" element={<p>Page not found.</p>} />
      </Routes>
    </div>
  );
}

// The keys start each page afresh when moving straight from one item to another.
function KeyedCategory({ topic }: { topic: Topic }) {
  const id = Number(useParams().id);
  return <CategoryPage key={id} id={id} topic={topic} />;
}

function KeyedWord({ topic }: { topic: Topic }) {
  const id = Number(useParams().id);
  return <WordPage key={id} id={id} topic={topic} />;
}

function KeyedReview({ topic }: { topic: Topic }) {
  const id = Number(useParams().id);
  return <ReviewPage key={id} id={id} topic={topic} />;
}
