package com.jvodev.networktransactions.web;

import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.jvodev.networktransactions.service.DnsClientService;
import com.jvodev.networktransactions.web.dto.Dtos.DnsClientDto;
import com.jvodev.networktransactions.web.dto.Dtos.DnsClientRequest;

import jakarta.validation.Valid;

@RestController
@RequestMapping("/api/clients")
public class DnsClientController {

    private final DnsClientService service;

    public DnsClientController(DnsClientService service) {
        this.service = service;
    }

    @GetMapping
    public List<DnsClientDto> list() {
        return service.findAll();
    }

    @GetMapping("/{id}")
    public DnsClientDto get(@PathVariable Long id) {
        return service.findById(id);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public DnsClientDto create(@Valid @RequestBody DnsClientRequest request) {
        return service.create(request);
    }

    @PutMapping("/{id}")
    public DnsClientDto update(@PathVariable Long id, @Valid @RequestBody DnsClientRequest request) {
        return service.update(id, request);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) {
        service.delete(id);
    }
}
