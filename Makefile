.DEFAULT_GOAL := help
SERVICES := api-gateway product-service cart-service order-service

.PHONY: help up down logs test lint smoke bootstrap render-% diff-%

help: ## Show this help
	@grep -E '^[a-zA-Z_%-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

up: ## Start the full local stack
	docker compose up --build -d

down: ## Stop the local stack
	docker compose down -v

logs: ## Tail local logs
	docker compose logs -f

test: ## Run unit tests for every service
	@for s in $(SERVICES); do echo "== $$s =="; (cd services/$$s && npm ci --silent && npm test) || exit 1; done

lint: ## Lint every service
	@for s in $(SERVICES); do (cd services/$$s && npm ci --silent && npm run lint) || exit 1; done

smoke: ## Hit the local gateway end-to-end
	./scripts/smoke-test.sh

bootstrap: ## Install ArgoCD root app into the cluster
	kubectl apply -f gitops/argocd/bootstrap/root-app.yaml

render-%: ## Render a service's manifests, e.g. make render-product-service ENV=prod
	helm template $* deploy/helm/microservice \
	  -f deploy/values/$*/base.yaml -f deploy/values/$*/$(ENV).yaml

diff-%: ## Diff a service against the live cluster (needs argocd CLI)
	argocd app diff $*-$(ENV)
