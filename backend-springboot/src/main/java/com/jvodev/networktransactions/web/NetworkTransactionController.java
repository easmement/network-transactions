package com.jvodev.networktransactions.web;

import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.jvodev.networktransactions.domain.Protocol;
import com.jvodev.networktransactions.domain.TransactionStatus;
import com.jvodev.networktransactions.service.NetworkTransactionService;
import com.jvodev.networktransactions.web.dto.Dtos.PageResponse;
import com.jvodev.networktransactions.web.dto.Dtos.TransactionDto;
import com.jvodev.networktransactions.web.dto.Dtos.TransactionRequest;

import jakarta.validation.Valid;

/**
 * CRUD for network transactions. List supports paging/sorting ({@code ?page=0&size=25&sort=timestamp,desc})
 * and filters: {@code clientId}, {@code status}, {@code protocol}, {@code destination} (substring).
 */
@RestController
@RequestMapping("/api/transactions")
public class NetworkTransactionController {

    private final NetworkTransactionService service;

    public NetworkTransactionController(NetworkTransactionService service) {
        this.service = service;
    }

    @GetMapping
    public PageResponse<TransactionDto> list(
            @RequestParam(required = false) Long clientId,
            @RequestParam(required = false) TransactionStatus status,
            @RequestParam(required = false) Protocol protocol,
            @RequestParam(required = false) String destination,
            @PageableDefault(size = 25, sort = "timestamp", direction = Sort.Direction.DESC) Pageable pageable) {
        return service.search(clientId, status, protocol, destination, pageable);
    }

    @GetMapping("/{id}")
    public TransactionDto get(@PathVariable Long id) {
        return service.findById(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TransactionDto create(@Valid @RequestBody TransactionRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    public TransactionDto update(@PathVariable Long id, @Valid @RequestBody TransactionRequest request) {
        return service.update(id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        service.delete(id);
    }
}
