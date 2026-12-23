import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { api, type Review, type Role } from "../lib/api.ts";
import { errorMessage } from "../lib/errors.ts";
import { formatDate } from "../lib/format.ts";

export function ReviewsPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const [params] = useSearchParams();
  const role = (params.get("role") === "renter" ? "renter" : "owner") as Role;
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api
      .reviews(Number(id), role)
      .then((result) => setReviews(result.reviews))
      .catch((err) => setError(errorMessage(err, t)));
  }, [id, role, t]);

  return (
    <div className="page narrow">
      <Link to={`/profile/${id}`}>←</Link>
      <h1>{role === "owner" ? t("reviews.asOwner") : t("reviews.asRenter")}</h1>
      {error ? <p className="error">{error}</p> : null}
      {reviews?.length === 0 ? <p className="muted">{t("profile.noReviews")}</p> : null}
      {reviews?.map((review) => (
        <article key={review.id} className="review-card">
          <header>
            <Link to={`/profile/${review.reviewerId}`}>{review.reviewerName}</Link>
            <span>{"★".repeat(review.rating)}</span>
            <time className="muted">{formatDate(review.createdAt)}</time>
          </header>
          {review.comment ? <p>{review.comment}</p> : null}
          {review.photos.length ? (
            <div className="gallery">
              {review.photos.map((photo) => (
                <img key={photo.id} src={photo.url} alt="" />
              ))}
            </div>
          ) : null}
        </article>
      ))}
    </div>
  );
}
